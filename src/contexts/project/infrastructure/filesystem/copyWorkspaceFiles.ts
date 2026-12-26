import { lstat, mkdir, open, unlink, link } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createProjectError } from '../../application/errors/ProjectErrors'
import { normalizeWorkspaceCreation } from '../../domain/value-objects/WorkspaceDefaults'

async function inspect(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}
function failed(): never {
  throw createProjectError('WORKSPACE_COPY_FAILED', 'Could not copy selected workspace files.')
}
async function fileAt(root: string, path: string, create: boolean) {
  const parts = path.split('/')
  const name = parts.pop()!
  let dir = root
  if (!(await lstat(dir)).isDirectory()) failed()
  for (const part of parts) {
    dir = join(dir, part)
    if (create && !(await inspect(dir))) await mkdir(dir)
    if (!(await lstat(dir)).isDirectory()) failed()
  }
  return join(dir, name)
}
async function contents(path: string) {
  const stat = await lstat(path)
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024) failed()
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const check = await file.stat()
    if (check.ino !== stat.ino || check.dev !== stat.dev || !check.isFile()) failed()
    return await file.readFile()
  } finally {
    await file.close()
  }
}
export async function copyWorkspaceFiles(
  source: string,
  destination: string,
  files: readonly string[]
) {
  normalizeWorkspaceCreation({ files, prefix: '', base: 'remote', location: 'nearby' })
  try {
    for (const path of files) {
      const data = await contents(await fileAt(source, path, false))
      const output = await fileAt(destination, path, true)
      if (await inspect(output)) {
        if (!(await contents(output)).equals(data)) failed()
        continue
      }
      // Publish a complete file exclusively. A retry can recognize earlier successful files.
      const temporary = join(dirname(output), '.cleancode-' + randomUUID())
      const handle = await open(temporary, 'wx', 0o600)
      try {
        try {
          await handle.writeFile(data)
        } finally {
          await handle.close()
        }
        await link(temporary, output)
      } finally {
        await unlink(temporary)
      }
    }
  } catch {
    failed()
  }
}
