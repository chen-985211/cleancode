import type { ImageCrop, ImagePoint } from '../application/CanvasImages'
import { validImageSize } from '../domain/CanvasImage'

export function imagePasteFiles(
  target: EventTarget | null,
  surface: HTMLElement,
  files: ArrayLike<File>
) {
  if (
    !(target instanceof Element) ||
    !surface.contains(target) ||
    (target !== surface && !target.matches('.react-flow, .react-flow__pane, .canvas-image-object'))
  )
    return []
  return Array.from(files).filter((file) =>
    /^image\/(png|jpeg|webp|bmp|gif|avif)$/i.test(file.type)
  )
}

export function imageCropFromDrag(start: ImagePoint, end: ImagePoint): ImageCrop | null {
  const x = Math.round(Math.min(start.x, end.x)),
    y = Math.round(Math.min(start.y, end.y))
  const width = Math.round(Math.max(start.x, end.x)) - x,
    height = Math.round(Math.max(start.y, end.y)) - y
  return width && height ? { x, y, width, height } : null
}

export function imagePlacement(
  size: { width: number; height: number },
  safe: ImageCrop,
  view: ImagePoint & { zoom: number }
) {
  const scale = Math.min(
    1,
    480 / size.width,
    360 / size.height,
    safe.width / (view.zoom * size.width),
    safe.height / (view.zoom * size.height)
  )
  return {
    scale,
    position: {
      x: (safe.x + safe.width / 2 - view.x) / view.zoom - (size.width * scale) / 2,
      y: (safe.y + safe.height / 2 - view.y) / view.zoom - (size.height * scale) / 2
    }
  }
}

export async function decodeImage(url: string) {
  const bitmap = new Image()
  bitmap.src = url
  await bitmap.decode()
  return bitmap
}

export async function readPastedImage(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const bitmap = await decodeImage(url)
    const width = bitmap.naturalWidth,
      height = bitmap.naturalHeight
    if (!validImageSize(width, height)) throw new Error('Unsupported image dimensions.')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Image canvas unavailable.')
    ctx.drawImage(bitmap, 0, 0)
    return { width, height, png: canvas.toDataURL('image/png') }
  } finally {
    URL.revokeObjectURL(url)
  }
}
