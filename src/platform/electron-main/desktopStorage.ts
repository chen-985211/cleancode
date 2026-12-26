import { lstat, opendir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type { DesktopPreferences } from '../ipc/desktopPreferences'

export async function measureWorkspace(root: string, deadline = Date.now() + 10000) {
  let bytes = 0,
    partial = false,
    remaining = 150000
  const pending = [root]
  while (pending.length) {
    const folder = pending.pop()!
    if (Date.now() > deadline) return { bytes, partial: true }
    try {
      if (!(await lstat(folder)).isDirectory()) {
        partial = true
        continue
      }
      const directory = await opendir(folder)
      let files: string[] = []
      async function count() {
        await Promise.all(
          files.map(async (path) => {
            try {
              const stats = await lstat(path)
              if (stats.isFile()) bytes += stats.size
            } catch {
              partial = true
            }
          })
        )
        files = []
      }
      for await (const entry of directory) {
        if (--remaining < 0 || Date.now() > deadline) return { bytes, partial: true }
        const path = join(folder, entry.name)
        if (entry.isDirectory()) pending.push(path)
        if (entry.isFile()) files.push(path)
        if (files.length >= 32) await count()
      }
      await count()
    } catch {
      partial = true
    }
  }
  return { bytes, partial }
}

export async function pruneRotatedLogs(
  directory: string,
  retention: DesktopPreferences['retention'],
  now = Date.now()
) {
  if (retention === 'keep') return
  const cutoff = now - Number(retention) * 86400000
  for (const [folder, name] of [
    ['logs', 'main.log'],
    ['terminal-runtime-provider', 'provider.log']
  ]) {
    const parent = join(directory, folder)
    for (const index of [3, 2, 1]) {
      try {
        if (!(await lstat(parent)).isDirectory()) break
        const file = join(parent, name + '.' + index)
        const info = await lstat(file)
        if (info.isFile() && Math.ceil(info.mtimeMs) < cutoff) await unlink(file)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
  }
}
