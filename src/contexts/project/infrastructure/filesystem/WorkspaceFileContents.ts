import { createHash, randomUUID } from 'node:crypto'
import { constants, type Stats } from 'node:fs'
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readlink,
  realpath,
  rm,
  rmdir,
  stat,
  type FileHandle
} from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  isWorkspaceFilePath,
  workspaceFilePreviewLimitKiB,
  workspaceMediaPreviewLimitMiB,
  type WorkspaceFileEdit,
  type WorkspaceFilePreview,
  type WorkspaceFileSaveResult,
  type WorkspaceMediaType
} from '../../application/dto/WorkspaceFiles'
import { createProjectError, ProjectApplicationError } from '../../application/errors/ProjectErrors'
import { workspaceFileReplacement } from './WorkspaceFileReplacement'
import { workspaceMediaType } from './WorkspaceMediaFormat'

const limit = workspaceFilePreviewLimitKiB * 1024
const bom = Buffer.from([0xef, 0xbb, 0xbf])

export function unavailable() {
  return createProjectError(
    'WORKSPACE_FILE_UNAVAILABLE',
    'The workspace file or directory is unavailable.'
  )
}

function saveFailed() {
  return createProjectError('WORKSPACE_FILE_SAVE_FAILED', 'Could not write the workspace file.')
}

function tooLarge() {
  return createProjectError(
    'WORKSPACE_FILE_EDIT_TOO_LARGE',
    'The edited workspace file exceeds the size limit.'
  )
}

function workspacePath(root: string, path: string, allowRoot = false) {
  if (!isWorkspaceFilePath(path, allowRoot) || (process.platform === 'win32' && path.includes(':')))
    throw unavailable()
  return join(root, path)
}

export async function checkedPath(root: string, path: string, allowRoot = false) {
  const target = workspacePath(root, path, allowRoot)
  if ((await realpath(target)) !== target) throw unavailable()
  return target
}

function revision(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

function hasBinaryControls(bytes: Buffer) {
  return bytes.some((byte) => byte < 32 && byte !== 9 && byte !== 10 && byte !== 12 && byte !== 13)
}

export function decodeWorkspaceText(bytes: Buffer): string | null {
  if (hasBinaryControls(bytes)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

function textPreview(bytes: Buffer): WorkspaceFilePreview {
  const text = decodeWorkspaceText(bytes)
  return text === null ? { kind: 'binary' } : { kind: 'text', text, revision: revision(bytes) }
}

function mediaPreview(mimeType: WorkspaceMediaType, bytes: ArrayBuffer): WorkspaceFilePreview {
  return { kind: 'media', mimeType, bytes, revision: revision(new Uint8Array(bytes)) }
}

export function classifyWorkspaceFile(
  bytes: Buffer,
  path: string,
  includeMedia: boolean
): WorkspaceFilePreview {
  if (bytes.length > limit) return { kind: 'too-large' }
  const mimeType = workspaceMediaType(bytes.subarray(0, 64), path)
  if (mimeType)
    return includeMedia ? mediaPreview(mimeType, Uint8Array.from(bytes).buffer) : { kind: 'binary' }
  return textPreview(bytes)
}

export async function readWorkspaceGitFile(
  root: string,
  path: string
): Promise<WorkspaceFilePreview> {
  const target = workspacePath(root, path)
  const parent = dirname(target)
  if ((await realpath(parent)) !== parent) throw unavailable()
  const before = await lstat(target)
  if (!before.isSymbolicLink()) return (await readWorkspaceFile(root, path, 'text')).preview
  // Git stores the link text. Its destination may be missing or outside this workspace.
  const bytes = await readlink(target, { encoding: 'buffer' })
  const after = await lstat(target)
  if (before.dev !== after.dev || before.ino !== after.ino || (await realpath(parent)) !== parent)
    throw unavailable()
  return textPreview(bytes)
}

async function readLargePreview(
  file: FileHandle,
  size: number,
  path: string,
  includeMedia: boolean
): Promise<WorkspaceFilePreview> {
  const header = Buffer.alloc(64)
  const { bytesRead } = await file.read(header, 0, header.length, 0)
  const mimeType =
    workspaceMediaType(header.subarray(0, bytesRead), path) ??
    (/\.svg$/i.test(path) ? 'image/svg+xml' : undefined)
  if (!mimeType) return { kind: 'too-large' }
  if (size > workspaceMediaPreviewLimitMiB * 1024 * 1024)
    return { kind: 'too-large', limitMiB: workspaceMediaPreviewLimitMiB }
  if (!includeMedia) return { kind: 'binary' }
  // Allocate only the measured size. A racing write must not expand the IPC payload.
  const bytes = new ArrayBuffer(size)
  const buffer = Buffer.from(bytes)
  let position = 0
  while (position < size) {
    const next = await file.read(buffer, position, size - position, position)
    if (!next.bytesRead) throw unavailable()
    position += next.bytesRead
  }
  if (
    (await file.stat()).size !== size ||
    !buffer.subarray(0, bytesRead).equals(header.subarray(0, bytesRead))
  )
    throw unavailable()
  return mediaPreview(mimeType, bytes)
}

export async function readWorkspaceFile(
  root: string,
  path: string,
  mode: 'preview' | 'text' | 'writable' = 'preview',
  readAccess?: (file: FileHandle, path: string) => Promise<string>
) {
  const target = await checkedPath(root, path)
  const file = await open(
    target,
    (mode === 'writable' ? constants.O_RDWR : constants.O_RDONLY) |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0)
  )
  try {
    const info = await file.stat()
    const current = await stat(await checkedPath(root, path))
    if (!info.isFile() || info.dev !== current.dev || info.ino !== current.ino) throw unavailable()
    const includeMedia = mode === 'preview'
    if (info.size > limit)
      return {
        preview: await readLargePreview(file, info.size, path, includeMedia),
        info,
        hasBom: false
      }
    // The file can grow between stat and read. Keep the read bounded on the handle itself.
    const buffer = Buffer.allocUnsafe(limit + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length)
      if (!bytesRead) break
      length += bytesRead
    }
    const bytes = buffer.subarray(0, length)
    return {
      preview: classifyWorkspaceFile(bytes, path, includeMedia),
      info,
      hasBom: bytes.subarray(0, bom.length).equals(bom),
      access: await readAccess?.(file, target)
    }
  } finally {
    await file.close()
  }
}

export async function saveWorkspaceFile(
  root: string,
  path: string,
  edit: WorkspaceFileEdit,
  verifyWorkspace?: () => Promise<void>
): Promise<WorkspaceFileSaveResult> {
  if (Buffer.byteLength(edit.text, 'utf8') > limit) throw tooLarge()
  const snapshot = await readWorkspaceFile(root, path, 'writable').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'EACCES' || error.code === 'EPERM') throw saveFailed()
      throw unavailable()
    }
  )
  if (snapshot.preview.kind !== 'text' || snapshot.preview.revision !== edit.expectedRevision)
    return { kind: 'conflict', current: snapshot.preview }
  const utf8 = Buffer.from(edit.text)
  if (hasBinaryControls(utf8) || utf8.toString('utf8') !== edit.text) throw saveFailed()
  const bytes = snapshot.hasBom ? Buffer.concat([bom, utf8]) : utf8
  if (bytes.length > limit) throw tooLarge()
  const target = join(root, path)
  const container = await mkdtemp(join(dirname(target), '.cleancode-save-')).catch(() => {
    throw saveFailed()
  })
  // Git never indexes a path component named .git. This private child also protects
  // backups after a crash, on linked worktrees and on separately mounted directories.
  const staging = join(container, '.git')
  try {
    await mkdir(staging, { mode: 0o700 })
  } catch {
    await rmdir(container)
    throw saveFailed()
  }
  const temporary = join(staging, 'draft')
  // After an exchange, the private directory can contain someone else's version.
  // Clean it only once that version has been verified or restored.
  let canRemove = true
  let stagedVersion: Stats | undefined
  try {
    const native = await workspaceFileReplacement()
    const staged = await open(temporary, 'wx', 0o600)
    let stagedAccess: string
    try {
      const original = await open(
        await checkedPath(root, path),
        constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
      )
      try {
        if (!sameFileVersion(snapshot.info, await original.stat()))
          return { kind: 'conflict', current: (await readWorkspaceFile(root, path)).preview }
        await native.copyAccess(original, staged, target, temporary)
        stagedAccess = await native.accessSignature(staged, temporary)
        if (stagedAccess !== (await native.accessSignature(original, target))) throw saveFailed()
      } finally {
        await original.close()
      }
      await staged.writeFile(bytes)
      await staged.sync()
    } finally {
      await staged.close()
    }
    stagedVersion = await lstat(temporary)
    const latest = await readWorkspaceFile(root, path, 'writable')
    if (
      latest.preview.kind !== 'text' ||
      latest.preview.revision !== edit.expectedRevision ||
      !sameFileVersion(snapshot.info, latest.info) ||
      snapshot.info.ctimeMs !== latest.info.ctimeMs
    )
      return { kind: 'conflict', current: latest.preview }
    canRemove = false
    const { displaced, accessPreserved } = await native.exchange(
      target,
      temporary,
      join(staging, randomUUID())
    )
    if (!accessPreserved) {
      await restoreDisplacedFile(target, displaced, stagedVersion)
      canRemove = true
      throw saveFailed()
    }
    const previous = await readWorkspaceFile(
      staging,
      basename(displaced),
      'text',
      native.accessSignature
    ).catch(() => null)
    if (
      previous?.preview.kind === 'text' &&
      previous.preview.revision === edit.expectedRevision &&
      sameFileVersion(latest.info, previous.info) &&
      previous.access === stagedAccess
    ) {
      // An external checkout is independent of the application's project transaction.
      // Keep the displaced version until the workspace also confirms this publication.
      try {
        await verifyWorkspace?.()
      } catch (error) {
        await restoreDisplacedFile(target, displaced, stagedVersion)
        canRemove = true
        throw error
      }
      canRemove = true
      return { kind: 'saved', revision: revision(bytes) }
    }
    await restoreDisplacedFile(target, displaced, stagedVersion)
    canRemove = true
    return { kind: 'conflict', current: (await readWorkspaceFile(root, path)).preview }
  } catch (error) {
    if (error instanceof ProjectApplicationError) throw error
    throw saveFailed()
  } finally {
    if (canRemove) {
      for (const entry of await readdir(staging, { withFileTypes: true })) {
        if (!entry.isDirectory()) await rm(join(staging, entry.name), { force: true })
      }
    } else {
      // A failed system call may already have moved the original (notably ReplaceFileW).
      // Remove only our own draft by name if it never moved, and keep all recovery copies.
      const leftover = await lstat(temporary).catch(() => null)
      if (stagedVersion && leftover && sameFileVersion(leftover, stagedVersion)) await rm(temporary)
    }
    for (const directory of [staging, container]) {
      await rmdir(directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST') throw error
      })
    }
  }
}

function sameFileVersion(a: Stats, b: Stats) {
  // A rename can change ctime. The inode, contents' modification time and access bits survive it.
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.mode === b.mode &&
    a.uid === b.uid &&
    a.gid === b.gid
  )
}

async function restoreDisplacedFile(target: string, displaced: string, installed: Stats) {
  const native = await workspaceFileReplacement()
  for (;;) {
    const current = await lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    // An external save (or deletion) after our exchange already owns the path.
    if (!current || !sameFileVersion(installed, current)) return
    const restoring = await lstat(displaced)
    const { displaced: previous, accessPreserved } = await native.exchange(
      target,
      displaced,
      join(dirname(displaced), randomUUID())
    )
    if (sameFileVersion(installed, await lstat(previous))) {
      if (!accessPreserved) throw saveFailed()
      return
    }
    // A second editor won the race during rollback. Put its newer version back.
    installed = restoring
    displaced = previous
  }
}
