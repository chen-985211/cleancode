import { AppError } from '../../../../shared-kernel/application/errors/AppError'
export const canvasImageErrorCodes = [
  'CANVAS_IMAGE_INVALID',
  'CANVAS_IMAGE_CHANGED',
  'CANVAS_IMAGE_CORRUPTED'
] as const

export class CanvasImageError extends AppError<(typeof canvasImageErrorCodes)[number]> {
  readonly context = 'canvas-image'
  constructor(code: (typeof canvasImageErrorCodes)[number], message: string) {
    super({ code, message, isExpected: true })
  }
}
