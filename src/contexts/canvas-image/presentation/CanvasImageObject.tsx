import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import type {
  CanvasImage,
  CanvasImageApi,
  ImagePoint,
  ImageScope
} from '../application/CanvasImages'
import { CanvasImageBitmap } from './CanvasImageBitmap'
import { CanvasImageEditor } from './CanvasImageEditor'
import { decodeImage } from './canvasImageInteraction'

interface Props {
  api: CanvasImageApi
  scope: ImageScope
  image: CanvasImage
  projectPoint(point: ImagePoint): ImagePoint
  changed(image: CanvasImage): void
  moveFailed(): void
}
export function CanvasImageObject({ api, scope, image, projectPoint, changed, moveFailed }: Props) {
  const { t } = useI18n()
  const [bitmap, setBitmap] = useState<HTMLImageElement | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [editor, setEditor] = useState<CanvasImage | null>(null)
  const [preview, setPreview] = useState<ImagePoint | null>(null)
  const drag = useRef<{ id: number; start: ImagePoint; origin: ImagePoint } | null>(null)
  const moving = useRef(false)
  const button = useRef<HTMLButtonElement>(null)
  const { projectId, workspaceId } = scope
  useEffect(() => {
    let live = true
    void api
      .read({ projectId, workspaceId, id: image.id })
      .then(decodeImage)
      .then((loaded) => {
        if (live) setBitmap(loaded)
      })
      .catch(() => {
        if (live) setLoadFailed(true)
      })
    return () => {
      live = false
    }
  }, [projectId, workspaceId, image.id, api])
  const target = { ...scope, id: image.id }
  function projected(e: PointerEvent) {
    return projectPoint({ x: e.clientX, y: e.clientY })
  }
  function delta(e: PointerEvent) {
    const active = drag.current!
    const point = projected(e)
    return {
      x: active.origin.x + point.x - active.start.x,
      y: active.origin.y + point.y - active.start.y
    }
  }
  function cancel(e: PointerEvent) {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    setPreview(null)
  }
  async function finish(e: PointerEvent) {
    if (drag.current?.id !== e.pointerId) return
    const position = delta(e)
    const origin = drag.current.origin
    drag.current = null
    if (position.x === origin.x && position.y === origin.y) {
      setPreview(null)
      return
    }
    setPreview(position)
    moving.current = true
    try {
      changed(await api.move({ ...target, position }))
    } catch {
      moveFailed()
    } finally {
      moving.current = false
      setPreview(null)
    }
  }
  const { x, y } = preview ?? image.position
  return (
    <>
      <button
        className="canvas-image-object nopan nodrag"
        type="button"
        ref={button}
        aria-label={t('canvas.image.edit')}
        title={t('canvas.image.openHint')}
        style={{
          left: x,
          top: y,
          width: image.edit.crop.width * image.scale,
          height: image.edit.crop.height * image.scale
        }}
        onDoubleClick={() => {
          if (bitmap) setEditor(image)
        }}
        onClick={(e) => {
          if (e.detail === 0 && bitmap) setEditor(image)
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || drag.current || moving.current) return
          drag.current = { id: e.pointerId, start: projected(e), origin: image.position }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (drag.current?.id === e.pointerId) setPreview(delta(e))
        }}
        onPointerUp={(e) => void finish(e)}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      >
        {bitmap ? (
          <CanvasImageBitmap bitmap={bitmap} crop={image.edit.crop} strokes={image.edit.strokes} />
        ) : (
          <span role="status">
            {t(loadFailed ? 'canvas.image.loadFailed' : 'canvas.image.loading')}
          </span>
        )}
      </button>
      {editor && bitmap && (
        <CanvasImageEditor
          image={editor}
          bitmap={bitmap}
          close={() => setEditor(null)}
          restoreFocus={() => button.current?.focus({ preventScroll: true })}
          save={async (edit) => {
            changed(await api.edit({ ...target, revision: editor.revision, edit }))
          }}
        />
      )}
    </>
  )
}
