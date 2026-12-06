import { constants } from 'node:fs'
import { open, opendir, realpath, stat } from 'node:fs/promises'
import { join, posix } from 'node:path'
import {
  isWorkspaceFilePath,
  workspaceFilePreviewLimitKiB,
  type WorkspaceFileEntry,
  type WorkspaceFileMatches,
  type WorkspaceFilePreview
} from '../../application/dto/WorkspaceFiles'
import { createProjectError } from '../../application/errors/ProjectErrors'
import type { WorkspaceFilesPort } from '../../application/ports/WorkspaceFilesPort'

const previewBytes = workspaceFilePreviewLimitKiB * 1024
const searchResultLimit = 150
const searchEntryLimit = 20000
const dependencyDirectories = new Set(['node_modules', '.pnpm-store', '.venv'])

function unavailable() {
  return createProjectError(
    'WORKSPACE_FILE_UNAVAILABLE',
    'The workspace file or directory is unavailable.'
  )
}

// Directory entries use slash-separated paths on every platform. Resolve the registered
// root itself, but never follow a link beneath it (including a link in an ancestor).
async function checkedPath(root: string, path: string, allowRoot = false) {
  if (!isWorkspaceFilePath(path, allowRoot) || (process.platform === 'win32' && path.includes(':')))
    throw unavailable()
  const target = join(root, path)
  if ((await realpath(target)) !== target) throw unavailable()
  return target
}

async function* directoryEntries(root: string, path: string): AsyncGenerator<WorkspaceFileEntry> {
  const directory = await opendir(await checkedPath(root, path, true))
  for await (const entry of directory) {
    if (!entry.isFile() && !entry.isDirectory()) continue
    const child = posix.join(path, entry.name)
    if (isWorkspaceFilePath(child))
      yield { path: child, kind: entry.isDirectory() ? 'directory' : 'file' }
  }
}

export class FileSystemWorkspaceFiles implements WorkspaceFilesPort {
  async list(directory: string, path: string): Promise<WorkspaceFileEntry[]> {
    try {
      const entries: WorkspaceFileEntry[] = []
      for await (const entry of directoryEntries(await realpath(directory), path))
        entries.push(entry)
      return entries.sort((a, b) => a.kind.localeCompare(b.kind) || a.path.localeCompare(b.path))
    } catch {
      throw unavailable()
    }
  }

  async search(directory: string, query: string): Promise<WorkspaceFileMatches> {
    const root = await realpath(directory).catch(() => {
      throw unavailable()
    })
    const needle = query.trim().toLowerCase()
    const paths: string[] = []
    const directories = ['']
    let scanned = 0
    let truncated = false
    for (const path of directories) {
      try {
        for await (const entry of directoryEntries(root, path)) {
          if (++scanned > searchEntryLimit) return { paths: paths.sort(), truncated: true }
          if (entry.kind === 'directory') {
            if (!dependencyDirectories.has(entry.path.split('/').at(-1)!))
              directories.push(entry.path)
          } else if (entry.path.toLowerCase().includes(needle)) {
            if (paths.length === searchResultLimit) return { paths: paths.sort(), truncated: true }
            paths.push(entry.path)
          }
        }
      } catch {
        if (!path) throw unavailable()
        truncated = true
      }
    }
    return { paths: paths.sort(), truncated }
  }

  async read(directory: string, path: string): Promise<WorkspaceFilePreview> {
    try {
      const root = await realpath(directory)
      const target = await checkedPath(root, path)
      const file = await open(
        target,
        constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
      )
      try {
        const info = await file.stat()
        const current = await stat(await checkedPath(root, path))
        if (!info.isFile() || info.dev !== current.dev || info.ino !== current.ino)
          throw unavailable()
        if (info.size > previewBytes) return { kind: 'too-large' }
        // A file can grow between stat and read. Bound bytes on the handle itself.
        const buffer = Buffer.allocUnsafe(previewBytes + 1)
        let length = 0
        while (length < buffer.length) {
          const { bytesRead } = await file.read(buffer, length, buffer.length - length)
          if (!bytesRead) break
          length += bytesRead
        }
        if (length > previewBytes) return { kind: 'too-large' }
        const bytes = buffer.subarray(0, length)
        if (
          bytes.some((byte) => byte < 32 && byte !== 9 && byte !== 10 && byte !== 12 && byte !== 13)
        )
          return { kind: 'binary' }
        try {
          return { kind: 'text', text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
        } catch {
          return { kind: 'binary' }
        }
      } finally {
        await file.close()
      }
    } catch {
      throw unavailable()
    }
  }
}
