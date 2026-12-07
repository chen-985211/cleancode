import { watch, type BigIntStats, type FSWatcher } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { basename, join, posix } from 'node:path'
import {
  isWorkspaceFilePath,
  isWorkspacePathAtOrBelow,
  workspaceFileParentPath,
  type WorkspaceFileChange,
  type WorkspaceFileChangeListener
} from '../../application/dto/WorkspaceFiles'

const directoryLimit = 512
const batchLimit = 256
interface DirectoryWatch {
  readonly handle: FSWatcher
  readonly identity: Promise<BigIntStats | undefined>
}

function directoryIdentity(target: string) {
  return lstat(target, { bigint: true }).catch(() => undefined)
}

export class WorkspaceFileObserver {
  private readonly directories = new Map<string, DirectoryWatch>()
  private pending: Map<string, WorkspaceFileChange['kind']> | null = new Map()
  private flushTimer?: NodeJS.Timeout
  private fallbackTimer?: NodeJS.Timeout

  constructor(
    private readonly root: string,
    private readonly notify: WorkspaceFileChangeListener
  ) {}

  // Callers have resolved this directory inside the workspace. Its ancestors observe
  // renames and editor saves that replace an inode instead of modifying it in place.
  track(path: string): void {
    if (this.directories.has(path)) return
    if (path) this.track(workspaceFileParentPath(path))
    if (this.directories.size >= directoryLimit) {
      this.enableFallback()
      return
    }
    try {
      const target = join(this.root, path)
      const watcher = watch(target, { persistent: false }, (event, name) => {
        if (this.directories.get(path)?.handle !== watcher) return
        if (!name || name === basename(target)) {
          void this.checkIdentity(path)
          this.queue(path ? { path, kind: 'entries' } : null)
          if (!name) return
        }
        const changed = posix.join(path, name)
        if (!isWorkspaceFilePath(changed)) return
        if (event === 'rename' && this.directories.has(changed)) void this.checkIdentity(changed)
        this.queue({ path: changed, kind: event === 'rename' ? 'entries' : 'content' })
      })
      this.directories.set(path, { handle: watcher, identity: directoryIdentity(target) })
      watcher.on('error', () => {
        if (this.directories.get(path)?.handle !== watcher) return
        this.forgetSubtree(path)
        this.enableFallback()
        this.queue(null)
      })
    } catch {
      this.enableFallback()
    }
  }

  private async checkIdentity(path: string): Promise<void> {
    const watched = this.directories.get(path)
    if (!watched) return
    const [before, after] = await Promise.all([
      watched.identity,
      directoryIdentity(join(this.root, path))
    ])
    if (this.directories.get(path) !== watched) return
    // macOS can deliver a rename from before this watch was installed. Keep the
    // live handle if the directory at this path is still the inode it was watching.
    if (before && after?.isDirectory() && before.dev === after.dev && before.ino === after.ino)
      return
    this.forgetSubtree(path)
    if (!path) this.enableFallback()
    this.queue(path ? { path, kind: 'entries' } : null)
  }

  close(): void {
    clearTimeout(this.flushTimer)
    clearInterval(this.fallbackTimer)
    this.forgetSubtree('')
  }

  private forgetSubtree(path: string): void {
    for (const [directory, watcher] of this.directories) {
      if (isWorkspacePathAtOrBelow(directory, path)) {
        this.directories.delete(directory)
        watcher.handle.close()
      }
    }
  }

  private enableFallback(): void {
    // File-descriptor limits and filesystems without native watches still converge.
    this.fallbackTimer ??= setInterval(() => this.notify(null), 5000).unref()
  }

  private queue(change: WorkspaceFileChange | null): void {
    if (!change || (this.pending && this.pending.size >= batchLimit)) this.pending = null
    else if (this.pending && this.pending.get(change.path) !== 'entries')
      this.pending.set(change.path, change.kind)
    this.flushTimer ??= setTimeout(() => {
      this.flushTimer = undefined
      const batch = this.pending
      this.pending = new Map()
      this.notify(batch && Array.from(batch, ([path, kind]) => ({ path, kind })))
    }, 100).unref()
  }
}
