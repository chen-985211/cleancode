import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import type { CanvasImage, ImageEdit, ImagePoint, ImageStroke } from '../application/CanvasImages'
import { imageCropFromDrag } from './canvasImageInteraction'
import { CanvasImageBitmap } from './CanvasImageBitmap'
import { CanvasImageToolbar, type ImageTool, type ImageToolbarViewport } from './CanvasImageToolbar'

export interface CanvasImageEditorProps {
  image: CanvasImage
  selected: boolean
  controlScale: number
  viewport: ImageToolbarViewport
  bitmap: HTMLImageElement | null
  loadFailed: boolean
  edit(revision: number, draft: ImageEdit): Promise<void>
  remove(): Promise<void>
}
type Gesture = { pointerId: number; start: ImagePoint; before: ImageEdit; tool: ImageTool }

export function CanvasImageEditor({
  image,
  selected,
  controlScale,
  viewport,
  bitmap,
  loadFailed,
  edit,
  remove
}: CanvasImageEditorProps) {
  const { t } = useI18n()
  const root = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLButtonElement>(null)
  const [session, setSession] = useState<{ source: CanvasImage; tool: ImageTool } | null>(null)
  const [draft, setDraft] = useState(image.edit)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const gesture = useRef<Gesture | null>(null)
  const busy = useRef(false)
  const source = session?.source ?? image
  const full = useMemo(
    () => ({ x: 0, y: 0, width: source.width, height: source.height }),
    [source.width, source.height]
  )
  const content = session ? draft : image.edit
  const view = session?.tool === 'crop' ? full : content.crop

  function choose(tool: ImageTool) {
    if (!bitmap || busy.current || gesture.current) return
    if (!session) setDraft(image.edit)
    setSession({ source, tool })
  }
  function finish() {
    gesture.current = null
    setSession(null)
    setFailed(false)
    if (root.current?.contains(document.activeElement))
      picture.current?.focus({ preventScroll: true })
  }
  function point(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: view.x + Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * view.width,
      y: view.y + Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) * view.height
    }
  }
  function begin(event: PointerEvent<HTMLCanvasElement>) {
    if (!session || busy.current || event.button !== 0 || gesture.current) return
    const start = point(event)
    gesture.current = { pointerId: event.pointerId, start, before: draft, tool: session.tool }
    event.currentTarget.setPointerCapture(event.pointerId)
    if (session.tool === 'pen') {
      const width = Math.min(
        Math.max(source.width, source.height),
        Math.max(1, (3 * view.width) / event.currentTarget.getBoundingClientRect().width)
      )
      setDraft({ ...draft, strokes: [...draft.strokes, { width, points: [start] }] })
    }
  }
  function advance(event: PointerEvent<HTMLCanvasElement>) {
    const drag = gesture.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const next = point(event)
    if (drag.tool === 'crop') {
      setDraft({ ...drag.before, crop: imageCropFromDrag(drag.start, next) ?? drag.before.crop })
    } else {
      setDraft((current) => {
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
    setDraft(gesture.current.before)
    gesture.current = null
  }
  async function commit() {
    if (!session || busy.current || gesture.current) return
    busy.current = true
    setPending(true)
    setFailed(false)
    try {
      await edit(session.source.revision, draft)
      finish()
    } catch {
      setFailed(true)
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  const crop = content.crop
  // Reveal the original around an existing crop while keeping its pixels at their canvas position.
  const frame = {
    width: view.width * source.scale,
    height: view.height * source.scale,
    left: session?.tool === 'crop' ? -source.edit.crop.x * source.scale : 0,
    top: session?.tool === 'crop' ? -source.edit.crop.y * source.scale : 0
  }
  return (
    <div
      className="canvas-image-node"
      style={session ? frame : undefined}
      ref={root}
      data-editing={session?.tool}
      data-shortcut-capture={session ? '' : undefined}
      onKeyDownCapture={(event) => {
        if (event.key === 'Escape' && session) {
          event.preventDefault()
          event.stopPropagation()
          if (!busy.current) finish()
        } else if (
          (event.key === 'Delete' || event.key === 'Backspace') &&
          (session ||
            (event.target instanceof Element && event.target.closest('.canvas-image-tools')))
        ) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
    >
      <button
        ref={picture}
        type="button"
        className={'canvas-image-object' + (session ? ' nodrag nopan' : '')}
        aria-label={t('canvas.image.edit')}
        aria-pressed={selected}
        aria-description={
          session
            ? t(session.tool === 'crop' ? 'canvas.image.cropHint' : 'canvas.image.penHint')
            : undefined
        }
        onDoubleClick={() => {
          if (!session) choose('pen')
        }}
        onClick={(event) => {
          if (event.detail === 0 && !session) choose('pen')
        }}
      >
        {bitmap ? (
          <span className="canvas-image-frame">
            <CanvasImageBitmap
              bitmap={bitmap}
              crop={view}
              strokes={content.strokes}
              aria-label={t('canvas.image.preview')}
              onPointerDown={begin}
              onPointerMove={advance}
              onPointerUp={(event) => {
                if (gesture.current?.pointerId === event.pointerId) {
                  advance(event)
                  gesture.current = null
                }
              }}
              onLostPointerCapture={abandon}
              onPointerCancel={abandon}
            />
            {session?.tool === 'crop' &&
              (crop.width !== full.width || crop.height !== full.height) && (
                <span
                  className="canvas-image-crop"
                  aria-hidden="true"
                  style={{
                    left: (100 * crop.x) / full.width + '%',
                    top: (100 * crop.y) / full.height + '%',
                    width: (100 * crop.width) / full.width + '%',
                    height: (100 * crop.height) / full.height + '%'
                  }}
                />
              )}
          </span>
        ) : (
          <span role="status">
            {t(loadFailed ? 'canvas.image.loadFailed' : 'canvas.image.loading')}
          </span>
        )}
      </button>
      <CanvasImageToolbar
        tool={session?.tool}
        ready={!!bitmap}
        pending={pending}
        failed={failed}
        viewport={viewport}
        frame={frame}
        controlScale={controlScale}
        choose={choose}
        save={commit}
        cancel={finish}
        remove={remove}
      />
    </div>
  )
}
