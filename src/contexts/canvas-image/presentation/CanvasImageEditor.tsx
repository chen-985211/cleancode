import { CropIcon, PencilSimpleIcon } from '@phosphor-icons/react'
import { Dialog } from 'radix-ui'
import { useRef, useState, type PointerEvent } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import type { CanvasImage, ImageEdit, ImagePoint, ImageStroke } from '../application/CanvasImages'
import { imageCropFromDrag } from './canvasImageInteraction'
import { CanvasImageBitmap } from './CanvasImageBitmap'

interface Props {
  image: CanvasImage
  bitmap: HTMLImageElement
  save(edit: ImageEdit): Promise<void>
  close(): void
  restoreFocus(): void
}
type Gesture = { pointerId: number; start: ImagePoint; before: ImageEdit; tool: 'crop' | 'pen' }

export function CanvasImageEditor({ image, bitmap, save, close, restoreFocus }: Props) {
  const { t } = useI18n()
  const [tool, setTool] = useState<Gesture['tool']>('pen')
  const [edit, setEdit] = useState(image.edit)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const gesture = useRef<Gesture | null>(null)
  const busy = useRef(false)
  const full = { x: 0, y: 0, width: image.width, height: image.height }

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(
        0,
        Math.min(image.width, ((event.clientX - rect.left) * image.width) / rect.width)
      ),
      y: Math.max(
        0,
        Math.min(image.height, ((event.clientY - rect.top) * image.height) / rect.height)
      )
    }
  }
  function begin(event: PointerEvent<HTMLCanvasElement>) {
    if (busy.current || event.button !== 0 || gesture.current) return
    const start = point(event)
    gesture.current = { pointerId: event.pointerId, start, before: edit, tool }
    event.currentTarget.setPointerCapture(event.pointerId)
    if (tool === 'pen') {
      const width = Math.min(
        Math.max(image.width, image.height),
        Math.max(1, (3 * image.width) / event.currentTarget.getBoundingClientRect().width)
      )
      setEdit({ ...edit, strokes: [...edit.strokes, { width, points: [start] }] })
    }
  }
  function advance(event: PointerEvent<HTMLCanvasElement>) {
    const drag = gesture.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const next = point(event)
    if (drag.tool === 'crop') {
      const crop = imageCropFromDrag(drag.start, next) ?? drag.before.crop
      setEdit({ ...drag.before, crop })
    } else {
      setEdit((current) => {
        const stroke = current.strokes.at(-1)!
        const last = stroke.points.at(-1)!
        if (last.x === next.x && last.y === next.y) return current
        const updated: ImageStroke = { ...stroke, points: [...stroke.points, next] }
        return { ...current, strokes: [...drag.before.strokes, updated] }
      })
    }
  }
  function abandon(event: PointerEvent<HTMLCanvasElement>) {
    if (gesture.current?.pointerId !== event.pointerId) return
    setEdit(gesture.current.before)
    gesture.current = null
  }
  async function commit() {
    if (busy.current || gesture.current) return
    busy.current = true
    setPending(true)
    setFailed(false)
    try {
      await save(edit)
      close()
    } catch {
      setFailed(true)
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  const crop = edit.crop
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy.current) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="canvas-image-backdrop" />
        <Dialog.Content
          aria-modal="true"
          className="canvas-image-editor"
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            restoreFocus()
          }}
          onPointerDownOutside={(e) => e.preventDefault()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <header>
            <Dialog.Title>{t('canvas.image.edit')}</Dialog.Title>
            <div className="canvas-image-tools" role="group" aria-label={t('canvas.image.tools')}>
              <button
                type="button"
                disabled={pending}
                aria-pressed={tool === 'crop'}
                onClick={() => setTool('crop')}
              >
                <CropIcon />
                {t('canvas.image.crop')}
              </button>
              <button
                type="button"
                disabled={pending}
                aria-pressed={tool === 'pen'}
                onClick={() => setTool('pen')}
              >
                <PencilSimpleIcon />
                {t('canvas.image.pen')}
              </button>
            </div>
          </header>
          <div className="canvas-image-stage">
            <div className="canvas-image-frame">
              <CanvasImageBitmap
                bitmap={bitmap}
                crop={full}
                strokes={edit.strokes}
                aria-label={t('canvas.image.preview')}
                onPointerDown={begin}
                onPointerMove={advance}
                onPointerUp={(e) => {
                  if (gesture.current?.pointerId === e.pointerId) {
                    advance(e)
                    gesture.current = null
                  }
                }}
                onLostPointerCapture={abandon}
                onPointerCancel={abandon}
              />
              <div
                className="canvas-image-crop"
                aria-hidden="true"
                hidden={crop.width === image.width && crop.height === image.height}
                style={{
                  left: (100 * crop.x) / image.width + '%',
                  top: (100 * crop.y) / image.height + '%',
                  width: (100 * crop.width) / image.width + '%',
                  height: (100 * crop.height) / image.height + '%'
                }}
              />
            </div>
          </div>
          <footer>
            <Dialog.Description role={failed ? 'alert' : undefined}>
              {failed
                ? t('canvas.image.saveFailed')
                : t(tool === 'crop' ? 'canvas.image.cropHint' : 'canvas.image.penHint')}
            </Dialog.Description>
            <Dialog.Close asChild>
              <button type="button" disabled={pending}>
                {t('common.cancel')}
              </button>
            </Dialog.Close>
            <button
              className="canvas-image-save"
              type="button"
              disabled={pending}
              onClick={() => void commit()}
            >
              {t('canvas.image.save')}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
