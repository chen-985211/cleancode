import { randomUUID } from 'node:crypto'
import { open, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isTodoItem, type TodoItem } from '../domain/ProjectTodoList'

export function missing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}
interface TodoStore {
  items: TodoItem[]
  retiredRevision: number
}
export async function readTodoStore(dir: string): Promise<TodoStore> {
  let raw: string
  try {
    raw = await readFile(join(dir, 'list.json'), 'utf8')
  } catch (error) {
    if (missing(error)) return { items: [], retiredRevision: 0 }
    throw error
  }
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw new Error('Invalid to-do store.')
  }
  if (data?.version !== 1 || !Array.isArray(data.items) || !data.items.every(isTodoItem))
    throw new Error('Invalid to-do store.')
  const retiredRevision = data.retiredRevision === undefined ? 0 : data.retiredRevision
  if (!Number.isSafeInteger(retiredRevision) || retiredRevision < 0)
    throw new Error('Invalid to-do revision.')
  return { items: data.items, retiredRevision }
}
async function syncTodoDirectory(dir: string) {
  if (process.platform === 'win32') return
  const handle = await open(dir, 'r')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}
export async function replaceFile(dir: string, name: string, data: string | Buffer) {
  const tmp = join(dir, randomUUID() + '.tmp')
  try {
    const f = await open(tmp, 'wx', 0o600)
    try {
      await f.writeFile(data)
      await f.sync()
    } finally {
      await f.close()
    }
    await rename(tmp, join(dir, name))
    await syncTodoDirectory(dir)
  } finally {
    await rm(tmp, { force: true })
  }
}
