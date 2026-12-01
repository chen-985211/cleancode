import { CanvasImageError } from '../application/errors/CanvasImageError'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CanvasImageRepository, ImageScope, ImageTarget } from '../application/CanvasImages'
import { isCanvasImage, isImageId, type CanvasImage } from '../domain/CanvasImage'

const pngPrefix = 'data:image/png;base64,'
const maxCanvasImageBytes = 64 * 1024 * 1024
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

export class FileCanvasImageRepository implements CanvasImageRepository {
  private readonly writes = new Map<string, Promise<unknown>>()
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
  private write<T>(scope: ImageScope, task: (dir: string) => Promise<T>) {
    const dir = this.directory(scope)
    const run = (this.writes.get(dir) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => task(dir))
    this.writes.set(dir, run)
    return run.finally(() => {
      if (this.writes.get(dir) === run) this.writes.delete(dir)
    })
  }
  async drain() {
    while (this.writes.size) await Promise.allSettled(this.writes.values())
  }
  async list(scope: ImageScope) {
    const dir = this.directory(scope)
    await this.writes.get(dir)?.catch(() => undefined)
    let names: string[]
    try {
      names = await readdir(dir)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    return Promise.all(names.filter(isImageId).map((id) => metadata(dir, id)))
  }
  async read(target: ImageTarget) {
    if (!isImageId(target.id))
      throw new CanvasImageError('CANVAS_IMAGE_INVALID', 'Invalid canvas image identifier.')
    return (
      pngPrefix +
      (await readFile(join(this.directory(target), target.id, 'original.png'), 'base64'))
    )
  }
  create(scope: ImageScope, image: CanvasImage, png: string) {
    return this.write(scope, async (dir) => {
      const bytes = decodePng(png, image.width, image.height)
      await mkdir(dir, { recursive: true })
      const tmp = await mkdtemp(join(dir, '.creating-'))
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
    return this.write(target, async (dir) => {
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
