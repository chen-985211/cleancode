import { useLayoutEffect, useRef, type CanvasHTMLAttributes } from 'react'
import type { ImageCrop, ImageStroke } from '../application/CanvasImages'

type Props = CanvasHTMLAttributes<HTMLCanvasElement> & {
  bitmap: HTMLImageElement
  crop: ImageCrop
  strokes: readonly ImageStroke[]
}

export function CanvasImageBitmap({ bitmap, crop, strokes, ...props }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  // The original remains full resolution. Limit the backing surface for each on-screen preview.
  const scale = Math.min(1, 1600 / crop.width, 1200 / crop.height)
  const width = Math.max(1, Math.round(crop.width * scale))
  const height = Math.max(1, Math.round(crop.height * scale))
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.save()
    ctx.clearRect(0, 0, width, height)
    ctx.scale(width / crop.width, height / crop.height)
    ctx.translate(-crop.x, -crop.y)
    ctx.drawImage(
      bitmap,
      crop.x,
      crop.y,
      crop.width,
      crop.height,
      crop.x,
      crop.y,
      crop.width,
      crop.height
    )
    // Ink is part of the image content and keeps the same pigment across application themes.
    ctx.strokeStyle = ctx.fillStyle = 'crimson'
    ctx.lineCap = ctx.lineJoin = 'round'
    for (const stroke of strokes) {
      const [first, ...rest] = stroke.points
      ctx.lineWidth = stroke.width
      ctx.beginPath()
      if (rest.length === 0) {
        ctx.arc(first.x, first.y, stroke.width / 2, 0, 2 * Math.PI)
        ctx.fill()
      } else {
        ctx.moveTo(first.x, first.y)
        for (const point of rest) ctx.lineTo(point.x, point.y)
        ctx.stroke()
      }
    }
    ctx.restore()
  }, [bitmap, crop, strokes, width, height])
  return <canvas {...props} ref={ref} width={width} height={height} />
}
