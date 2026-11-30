import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isTodoId, type TodoItem } from '../domain/ProjectTodoList'
import {
  parseTodoImageData,
  type TodoAttachmentSelection,
  type TodoImage,
  type TodoRepository
} from '../application/ProjectTodos'

import { missing, readTodoStore, replaceFile } from './todoStoreFiles'

export class FileTodoRepository implements TodoRepository {
  private readonly pending = new Map<string, Promise<unknown>>()
  // A pasted path must still resolve if the user removes the source before submitting the prompt.
  private readonly handedOffImages = new Set<string>()
  constructor(
    private readonly root: string,
    private readonly changed?: (projectId: string) => void
  ) {}
  async drain() {
    while (this.pending.size) await Promise.allSettled(this.pending.values())
  }
  list(projectId: string) {
    return this.serial(projectId, async (dir) => {
      const { items } = await readTodoStore(dir)
      await discardUnusedImages(dir, items, this.handedOffImages)
      return items
    })
  }
  async image(projectId: string, id: string) {
    if (!isTodoId(id)) throw new Error('Invalid to-do image identifier.')
    return this.serial(projectId, (dir) => readFile(join(dir, id + '.image'), 'utf8'))
  }
  prepareForAgent(
    projectId: string,
    id: string,
    pngImages: readonly TodoImage[] = [],
    selection?: TodoAttachmentSelection
  ) {
    return this.serial(projectId, async (dir) => {
      const item = (await readTodoStore(dir)).items.find((row) => row.id === id)
      if (!item) throw new Error('To-do is no longer available.')
      if (
        (selection?.kind === 'image' && !item.images.includes(selection.id)) ||
        (selection?.kind === 'link' && !item.links.includes(selection.url))
      )
        throw new Error('To-do attachment is no longer available.')
      const imageIds = selection ? (selection.kind === 'image' ? [selection.id] : []) : item.images
      const converted = new Map(pngImages.map((image) => [image.id, image.data]))
      if (
        converted.size !== pngImages.length ||
        pngImages.some((image) => !imageIds.includes(image.id))
      )
        throw new Error('To-do attachments changed during image preparation.')
      const imagesForPng: TodoImage[] = []
      const imagePaths: string[] = []
      for (const imageId of imageIds) {
        const data = await readFile(join(dir, imageId + '.image'), 'utf8')
        let image = parseTodoImageData(data)
        if (!image) throw new Error('Invalid to-do image data.')
        if (image.extension === 'avif' || image.extension === 'bmp') {
          if (!converted.has(imageId)) {
            imagesForPng.push({ id: imageId, data })
            continue
          }
          image = parseTodoImageData(converted.get(imageId))
          if (image?.extension !== 'png' || !image.base64.startsWith('iVBORw0KGgo'))
            throw new Error('Invalid PNG attachment.')
        } else if (converted.has(imageId)) throw new Error('Unexpected converted image.')
        const name = imageId + '.' + image.extension
        await replaceFile(dir, name, Buffer.from(image.base64, 'base64'))
        imagePaths.push(join(dir, name))
      }
      const content = {
        title: selection ? '' : item.text,
        note: selection ? '' : item.note,
        links: selection ? (selection.kind === 'link' ? [selection.url] : []) : item.links,
        imagePaths
      }
      if (imagesForPng.length) return { ...content, imagesForPng }
      for (const path of imagePaths) this.handedOffImages.add(path)
      return content
    })
  }
  change(
    projectId: string,
    images: TodoImage[],
    apply: (items: TodoItem[], initialRevision: number) => TodoItem[]
  ) {
    return this.serial(projectId, async (dir) => {
      const { items: before, retiredRevision } = await readTodoStore(dir)
      const after = apply(before, retiredRevision + 1)
      if (before.length === after.length && before.every((row, i) => row === after[i])) return
      const known = new Set(before.flatMap((item) => item.images))
      const needed = new Set(after.flatMap((item) => item.images))
      const added = new Map(images.map((image) => [image.id, image.data]))
      for (const id of needed)
        if (!known.has(id) && !added.has(id)) throw new Error('Missing to-do image.')
      const surviving = new Set(after.map((row) => row.id))
      const retired = before.reduce(
        (max, row) => (surviving.has(row.id) ? max : Math.max(max, row.revision ?? 1)),
        retiredRevision
      )
      if (after.some((row) => !Number.isSafeInteger(row.revision ?? 1)))
        throw new Error('To-do revision exhausted.')
      await mkdir(dir, { recursive: true })
      for (const [id, data] of added) {
        if (!needed.has(id) || known.has(id)) continue
        await replaceFile(dir, id + '.image', data)
      }
      await replaceFile(
        dir,
        'list.json',
        JSON.stringify({ version: 1, items: after, ...(retired && { retiredRevision: retired }) })
      )
      try {
        this.changed?.(projectId)
      } catch {
        // A closed renderer cannot undo the committed list or require a write retry.
      }
      for (const id of known)
        if (!needed.has(id)) await rm(join(dir, id + '.image'), { force: true })
    })
  }
  private directory(projectId: string) {
    return join(this.root, 'todos', createHash('sha256').update(projectId).digest('hex'))
  }
  private async serial<T>(projectId: string, work: (dir: string) => Promise<T>): Promise<T> {
    const next = (this.pending.get(projectId) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => work(this.directory(projectId)))
    this.pending.set(projectId, next)
    try {
      return await next
    } finally {
      if (this.pending.get(projectId) === next) this.pending.delete(projectId)
    }
  }
}
async function discardUnusedImages(dir: string, items: TodoItem[], handedOff: ReadonlySet<string>) {
  const keep = new Set(items.flatMap((item) => item.images))
  let files: string[]
  try {
    files = await readdir(dir)
  } catch (error) {
    if (missing(error)) return
    throw error
  }
  for (const name of files) {
    const attachment = /^(.+)\.(image|png|jpeg|webp|gif|avif|bmp)$/.exec(name)
    if (
      (attachment &&
        isTodoId(attachment[1]) &&
        !keep.has(attachment[1]) &&
        !handedOff.has(join(dir, name))) ||
      name.endsWith('.tmp')
    )
      await rm(join(dir, name), { force: true })
  }
}
