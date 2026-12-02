import { CanvasImageError } from './errors/CanvasImageError'
import {
  isCanvasImage,
  isImageId,
  isImagePoint,
  validImageEdit,
  type CanvasImage,
  type ImageEdit,
  type ImagePoint
} from '../domain/CanvasImage'

export type {
  CanvasImage,
  ImageEdit,
  ImageCrop,
  ImagePoint,
  ImageStroke
} from '../domain/CanvasImage'
export interface ImageScope {
  readonly projectId: string
  readonly workspaceId: string
}
export interface ImageTarget extends ImageScope {
  readonly id: string
}
interface CanvasImageRestore {
  readonly images: CanvasImage[]
  readonly unreadableIds: string[]
}
export interface CreateCanvasImage extends ImageTarget {
  readonly png: string
  readonly width: number
  readonly height: number
  readonly scale: number
  readonly position: ImagePoint
}
export interface CanvasImageApi {
  remove(target: ImageTarget): Promise<void>
  list(scope: ImageScope): Promise<CanvasImage[]>
  restore(scope: ImageScope): Promise<CanvasImageRestore>
  read(target: ImageTarget): Promise<string>
  create(command: CreateCanvasImage): Promise<CanvasImage>
  move(command: ImageTarget & { position: ImagePoint }): Promise<CanvasImage>
  edit(command: ImageTarget & { revision: number; edit: ImageEdit }): Promise<CanvasImage>
}
export interface CanvasImageRepository {
  remove(target: ImageTarget): Promise<void>
  restore(scope: ImageScope): Promise<CanvasImageRestore>
  listIds(scope: ImageScope): Promise<string[]>
  read(target: ImageTarget): Promise<string>
  create(scope: ImageScope, image: CanvasImage, png: string): Promise<CanvasImage>
  update(target: ImageTarget, change: (image: CanvasImage) => CanvasImage): Promise<CanvasImage>
}
export class CanvasImages implements CanvasImageApi {
  constructor(private readonly repository: CanvasImageRepository) {}
  async list(scope: ImageScope) {
    return (await this.restore(scope)).images
  }
  restore(scope: ImageScope) {
    return this.repository.restore(scope)
  }
  listIds(scope: ImageScope) {
    return this.repository.listIds(scope)
  }
  read(target: ImageTarget) {
    return this.repository.read(target)
  }
  remove(target: ImageTarget) {
    if (!isImageId(target.id))
      throw new CanvasImageError('CANVAS_IMAGE_INVALID', 'Invalid canvas image identifier.')
    return this.repository.remove(target)
  }
  async create(command: CreateCanvasImage) {
    const { id, width, height, scale, position, png } = command
    const image: CanvasImage = {
      id,
      width,
      height,
      scale,
      position,
      revision: 0,
      edit: { crop: { x: 0, y: 0, width, height }, strokes: [] }
    }
    if (!isCanvasImage(image))
      throw new CanvasImageError('CANVAS_IMAGE_INVALID', 'Invalid canvas image.')
    return this.repository.create(command, image, png)
  }
  async move(command: ImageTarget & { position: ImagePoint }) {
    if (!isImagePoint(command.position))
      throw new CanvasImageError('CANVAS_IMAGE_INVALID', 'Invalid image position.')
    return this.repository.update(command, (image) => ({ ...image, position: command.position }))
  }
  edit(command: ImageTarget & { revision: number; edit: ImageEdit }) {
    return this.repository.update(command, (image) => {
      if (command.revision !== image.revision)
        throw new CanvasImageError('CANVAS_IMAGE_CHANGED', 'Canvas image edit is stale.')
      if (!validImageEdit(command.edit, image.width, image.height))
        throw new CanvasImageError('CANVAS_IMAGE_INVALID', 'Invalid image edit.')
      return { ...image, edit: command.edit, revision: image.revision + 1 }
    })
  }
}
