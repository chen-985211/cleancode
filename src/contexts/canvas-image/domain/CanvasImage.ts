export interface ImagePoint {
  readonly x: number
  readonly y: number
}
export interface ImageCrop extends ImagePoint {
  readonly width: number
  readonly height: number
}
export interface ImageStroke {
  readonly width: number
  readonly points: readonly ImagePoint[]
}
export interface ImageEdit {
  readonly crop: ImageCrop
  readonly strokes: readonly ImageStroke[]
}
export const maxCanvasImageStrokePoints = 200_000
export interface CanvasImage {
  readonly id: string
  readonly width: number
  readonly height: number
  readonly scale: number
  readonly position: ImagePoint
  readonly revision: number
  readonly edit: ImageEdit
}

export function isImageId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isImagePoint(value: unknown): value is ImagePoint {
  return isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y)
}

export function validImageSize(width: number, height: number) {
  return (
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    width > 0 &&
    height > 0 &&
    width <= 16384 &&
    height <= 16384 &&
    width * height <= 32 * 1024 * 1024
  )
}

export function validImageEdit(value: unknown, width: number, height: number): value is ImageEdit {
  if (!isRecord(value) || !isRecord(value.crop) || !Array.isArray(value.strokes)) return false
  const { x, y, width: w, height: h } = value.crop
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof w !== 'number' ||
    typeof h !== 'number' ||
    ![x, y, w, h].every(Number.isSafeInteger) ||
    x < 0 ||
    y < 0 ||
    w < 1 ||
    h < 1 ||
    x + w > width ||
    y + h > height
  )
    return false
  let points = 0
  return value.strokes.every((stroke: unknown) => {
    if (
      !isRecord(stroke) ||
      typeof stroke.width !== 'number' ||
      !Number.isFinite(stroke.width) ||
      stroke.width <= 0 ||
      stroke.width > Math.max(width, height) ||
      !Array.isArray(stroke.points) ||
      !stroke.points.length
    )
      return false
    points += stroke.points.length
    return (
      points <= maxCanvasImageStrokePoints &&
      stroke.points.every(
        (p: unknown) => isImagePoint(p) && p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height
      )
    )
  })
}

export function isCanvasImage(value: unknown): value is CanvasImage {
  return (
    isRecord(value) &&
    isImageId(value.id) &&
    typeof value.width === 'number' &&
    typeof value.height === 'number' &&
    validImageSize(value.width, value.height) &&
    typeof value.scale === 'number' &&
    value.scale > 0 &&
    value.scale <= 1 &&
    isImagePoint(value.position) &&
    typeof value.revision === 'number' &&
    Number.isSafeInteger(value.revision) &&
    value.revision >= 0 &&
    validImageEdit(value.edit, value.width, value.height)
  )
}
