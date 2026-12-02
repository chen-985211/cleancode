import { CanvasImageError } from '../application/errors/CanvasImageError'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CanvasImageRepository, ImageScope, ImageTarget } from '../application/CanvasImages'
import { isCanvasImage, isImageId, type CanvasImage } from '../domain/CanvasImage'

const pngPrefix = 'data:image/png;base64,'
const maxCanvasImageBytes = 64 * 1024 * 1024
const removedPrefix = '.removed-'
const creatingPrefix = '.creating-'

// Renaming the directory commits the deletion. A later workspace load retries
// cleanup if the app quits or the OS still holds a handle on the PNG.
async function discardTemporaryDirectory(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true, maxRetries: 2 }).catch(() => undefined)
}
function decodePng(data: string, width: number, height: number) {
  if (
    !data.startsWith(pngPrefix) ||
    data.length > pngPrefix.length + 4 * Math.ceil(maxCanvasImageBytes / 3)
  )
    throw new CanvasImageError('CANVAS_IMAGE_INVALID', 'Invalid canvas image data.')
  const bytes = Buffer.from(data.slice(pngPrefix.length), 'base64')
  if (
    bytes.length < 33 ||
    bytes.length > maxCanvasImageBytes ||
    bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    bytes.toString('ascii', 12, 16) !== 'IHDR' ||
    bytes.readUInt32BE(16) !== width ||
    bytes.readUInt32BE(20) !== height
  )
    throw new CanvasImageError('CANVAS_IMAGE_INVALID', 'Invalid canvas image dimensions.')
  return bytes
}

async function metadata(dir: string, id: string): Promise<CanvasImage> {
  const parsed = JSON.parse(await readFile(join(dir, id, 'image.json'), 'utf8'))
  if (parsed?.version !== 1 || !isCanvasImage(parsed.image) || parsed.image.id !== id)
    throw new CanvasImageError('CANVAS_IMAGE_CORRUPTED', 'Invalid stored canvas image.')
  return parsed.image
}
const serialize = (image: CanvasImage) => JSON.stringify({ version: 1, image })

async function imageDirectoryNames(dir: string) {
  try {
    return await readdir(dir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

export class FileCanvasImageRepository implements CanvasImageRepository {
  private readonly operations = new Map<string, Promise<unknown>>()
  constructor(private readonly root: string) {}
  private directory(scope: ImageScope) {
    return join(
      this.root,
      'canvas-images',
      createHash('sha256')
        .update(JSON.stringify([scope.projectId, scope.workspaceId]))
        .digest('hex')
    )
  }
  private inWorkspace<T>(scope: ImageScope, task: (dir: string) => Promise<T>) {
    const dir = this.directory(scope)
    const run = (this.operations.get(dir) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => task(dir))
    this.operations.set(dir, run)
    return run.finally(() => {
      if (this.operations.get(dir) === run) this.operations.delete(dir)
    })
  }
  async drain() {
    while (this.operations.size) await Promise.allSettled(this.operations.values())
  }
  listIds(scope: ImageScope) {
    return this.inWorkspace(scope, async (dir) =>
      (await imageDirectoryNames(dir)).filter(isImageId)
    )
  }
  restore(scope: ImageScope) {
    return this.inWorkspace(scope, async (dir) => {
      const names = await imageDirectoryNames(dir)
      const temporary = names.filter(
        (name) =>
          /^\.creating-[A-Za-z0-9]{6}$/.test(name) ||
          (name.startsWith(removedPrefix) && isImageId(name.slice(removedPrefix.length)))
      )
      await Promise.all(temporary.map((name) => discardTemporaryDirectory(join(dir, name))))
      const ids = names.filter(isImageId)
      const records = await Promise.allSettled(ids.map((id) => metadata(dir, id)))
      const images: CanvasImage[] = []
      const unreadableIds: string[] = []
      records.forEach((record, index) => {
        if (record.status === 'fulfilled') images.push(record.value)
        else unreadableIds.push(ids[index]!)
      })
      return { images, unreadableIds }
    })
  }
  async read(target: ImageTarget) {
    if (!isImageId(target.id))
      throw new CanvasImageError('CANVAS_IMAGE_INVALID', 'Invalid canvas image identifier.')
    return (
      pngPrefix +
      (await readFile(join(this.directory(target), target.id, 'original.png'), 'base64'))
    )
  }
  remove(target: ImageTarget) {
    if (!isImageId(target.id))
      throw new CanvasImageError('CANVAS_IMAGE_INVALID', 'Invalid canvas image identifier.')
    return this.inWorkspace(target, async (dir) => {
      const removed = join(dir, removedPrefix + randomUUID())
      try {
        await rename(join(dir, target.id), removed)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
        throw error
      }
      await discardTemporaryDirectory(removed)
    })
  }
  create(scope: ImageScope, image: CanvasImage, png: string) {
    return this.inWorkspace(scope, async (dir) => {
      const bytes = decodePng(png, image.width, image.height)
      await mkdir(dir, { recursive: true })
      const tmp = await mkdtemp(join(dir, creatingPrefix))
      try {
        await writeFile(join(tmp, 'original.png'), bytes, { flush: true })
        await writeFile(join(tmp, 'image.json'), serialize(image), { flush: true })
        await rename(tmp, join(dir, image.id))
      } finally {
        await rm(tmp, { recursive: true, force: true })
      }
      return image
    })
  }
  update(target: ImageTarget, change: (image: CanvasImage) => CanvasImage) {
    return this.inWorkspace(target, async (dir) => {
      if (!isImageId(target.id))
        throw new CanvasImageError('CANVAS_IMAGE_INVALID', 'Invalid canvas image identifier.')
      const next = change(await metadata(dir, target.id))
      const tmp = join(dir, target.id, randomUUID() + '.tmp')
      try {
        await writeFile(tmp, serialize(next), { flush: true })
        await rename(tmp, join(dir, target.id, 'image.json'))
      } finally {
        await rm(tmp, { force: true })
      }
      return next
    })
  }
}
