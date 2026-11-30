import { randomUUID } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { todoStates, todosInStatus, type TodoItem } from '../domain/ProjectTodoList'
import { missing, readItems, replaceFile, syncTodoDirectory } from './todoStoreFiles'

/** Publish the shared list only after every legacy list and referenced image has been copied. */
export async function openTodoDirectory(root: string): Promise<string> {
  const base = join(root, 'todos')
  const shared = join(base, 'shared')
  try {
    await access(join(shared, 'list.json'))
    return shared
  } catch (error) {
    if (!missing(error)) throw error
  }
  await mkdir(base, { recursive: true })
  const legacy = (await readdir(base, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && /^[a-f0-9]{64}$/.test(entry.name))
    .map((entry) => entry.name)
    .sort()
  const stage = await mkdtemp(join(base, '.import-'))
  try {
    const groups: TodoItem[][] = []
    const itemIds = new Set<string>()
    const imageIds = new Set<string>()
    for (const key of legacy) {
      const dir = join(base, key)
      const rows = await readItems(dir)
      const imageMap = new Map<string, string>()
      for (const image of new Set(rows.flatMap((row) => row.images))) {
        const id = imageIds.has(image) ? randomUUID() : image
        await replaceFile(stage, id + '.image', await readFile(join(dir, image + '.image')))
        imageIds.add(id)
        imageMap.set(image, id)
      }
      groups.push(
        rows.map((row) => {
          const id = itemIds.has(row.id) ? randomUUID() : row.id
          itemIds.add(id)
          return { ...row, id, images: row.images.map((image) => imageMap.get(image)!) }
        })
      )
    }
    const items = groups.flat()
    if (groups.filter((group) => group.length).length > 1) {
      for (const status of todoStates)
        groups
          .flatMap((group) => todosInStatus(group, status))
          .forEach((row, index) => {
            row.groupPosition = index
          })
    }
    await replaceFile(stage, 'list.json', JSON.stringify({ version: 1, items }))
    try {
      await rename(stage, shared)
    } catch (error) {
      // A second opener may have published the same complete import.
      if (!['ENOTEMPTY', 'EEXIST', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? ''))
        throw error
      await access(join(shared, 'list.json'))
    }
    await syncTodoDirectory(base)
    return shared
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}
