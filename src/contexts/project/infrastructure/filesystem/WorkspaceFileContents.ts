import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  isWorkspaceFilePath,
  workspaceFilePreviewLimitKiB,
  type WorkspaceFileEdit,
  type WorkspaceFilePreview,
  type WorkspaceFileSaveResult
} from '../../application/dto/WorkspaceFiles'
import { createProjectError } from '../../application/errors/ProjectErrors'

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

export async function checkedPath(root: string, path: string, allowRoot = false) {
  if (!isWorkspaceFilePath(path, allowRoot) || (process.platform === 'win32' && path.includes(':')))
    throw unavailable()
  const target = join(root, path)
  if ((await realpath(target)) !== target) throw unavailable()
  return target
}

function revision(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

function hasBinaryControls(bytes: Buffer) {
  return bytes.some((byte) => byte < 32 && byte !== 9 && byte !== 10 && byte !== 12 && byte !== 13)
}

function classify(bytes: Buffer): WorkspaceFilePreview {
  if (bytes.length > limit) return { kind: 'too-large' }
  if (hasBinaryControls(bytes)) return { kind: 'binary' }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { kind: 'text', text, revision: revision(bytes) }
  } catch {
    return { kind: 'binary' }
  }
}

export async function readWorkspaceFile(root: string, path: string, writable = false) {
  const target = await checkedPath(root, path)
  const file = await open(
    target,
    (writable ? constants.O_RDWR : constants.O_RDONLY) |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0)
  )
  try {
    const info = await file.stat()
    const current = await stat(await checkedPath(root, path))
    if (!info.isFile() || info.dev !== current.dev || info.ino !== current.ino) throw unavailable()
    if (info.size > limit) return { preview: { kind: 'too-large' } as const, info, hasBom: false }
    // The file can grow between stat and read. Keep the read bounded on the handle itself.
    const buffer = Buffer.allocUnsafe(limit + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length)
      if (!bytesRead) break
      length += bytesRead
    }
    const bytes = buffer.subarray(0, length)
    return { preview: classify(bytes), info, hasBom: bytes.subarray(0, bom.length).equals(bom) }
  } finally {
    await file.close()
  }
}

export async function saveWorkspaceFile(
  root: string,
  path: string,
  edit: WorkspaceFileEdit
): Promise<WorkspaceFileSaveResult> {
  if (Buffer.byteLength(edit.text, 'utf8') > limit) throw tooLarge()
  const snapshot = await readWorkspaceFile(root, path, true).catch(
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
  const temporary = join(dirname(target), '.cleancode-save-' + randomUUID())
  const staged = await open(temporary, 'wx', 0o600).catch(() => {
    throw saveFailed()
  })
  try {
    try {
      await staged.writeFile(bytes)
      await staged.chmod(snapshot.info.mode & 0o777)
    } finally {
      await staged.close()
    }
    // Recheck after staging so an external save during the write is visible before replacement.
    const latest = await readWorkspaceFile(root, path, true)
    if (latest.preview.kind !== 'text' || latest.preview.revision !== edit.expectedRevision)
      return { kind: 'conflict', current: latest.preview }
    await rename(temporary, target)
    return { kind: 'saved', revision: revision(bytes) }
  } catch {
    throw saveFailed()
  } finally {
    await rm(temporary, { force: true })
  }
}
