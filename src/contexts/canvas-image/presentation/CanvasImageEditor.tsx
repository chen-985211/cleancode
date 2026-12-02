import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../presentation/shared/components/Tooltip'
import { CanvasImageIconButton } from './CanvasImageIconButton'
import type { CanvasImage, ImageEdit, ImagePoint } from '../application/CanvasImages'
import { maxCanvasImageStrokePoints } from '../domain/CanvasImage'
import { imageCropFromDrag, rectangleStroke } from './canvasImageInteraction'
import {
  openImageDraft,
  recordImageGesture,
  stepImageHistory,
  type HistoryDirection,
  type ImageDraft
} from './canvasImageEditHistory'
import { CanvasImageBitmap } from './CanvasImageBitmap'
import { CanvasImageToolbar, type ImageTool, type ImageToolbarViewport } from './CanvasImageToolbar'
import { trackCanvasImagePointer } from './trackCanvasImagePointer'

const toolHints = {
  crop: 'canvas.image.cropHint',
  pen: 'canvas.image.penHint',
  rectangle: 'canvas.image.rectangleHint'
} as const

export interface CanvasImageEditorProps {
  image: CanvasImage
  selected: boolean
  children?: ReactNode
  controlScale: number
  viewport: ImageToolbarViewport
  bitmap: HTMLImageElement | null
  loadFailed: boolean
  edit(revision: number, draft: ImageEdit): Promise<void>
  remove(): Promise<void>
}
export function CanvasImageEditor({
  image,
  selected,
  children,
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
  const [session, setSession] = useState<{ source: CanvasImage; tool: ImageTool | null } | null>(
    null
  )
  const [draft, setDraft] = useState(() => openImageDraft(image.edit))
  const [limitReached, setLimitReached] = useState(false)
  // Pointer samples and an immediate Save must read the same edit, even between React renders.
  const latestDraft = useRef(draft)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'awaiting-refresh' | 'failed'>(
    'idle'
  )
  const pending = saveState === 'saving' || saveState === 'awaiting-refresh'
  const suspendTools = !selected && !pending
  const [previousSuspendTools, setPreviousSuspendTools] = useState(suspendTools)
  const gesture = useRef<ReturnType<typeof trackCanvasImagePointer> | null>(null)
  const busy = useRef(false)
  const tool = session?.tool ?? null
  const source = session?.tool ? session.source : image
  const full = useMemo(
    () => ({ x: 0, y: 0, width: source.width, height: source.height }),
    [source.width, source.height]
  )
  const content = tool ? draft.edit : image.edit
  const view = tool === 'crop' ? full : content.crop

  if (suspendTools !== previousSuspendTools) {
    setPreviousSuspendTools(suspendTools)
    if (suspendTools && session?.tool) setSession({ ...session, tool: null })
  }
  if (saveState === 'awaiting-refresh' && session && image.revision > session.source.revision) {
    setSession(null)
    setSaveState('idle')
  }
  useEffect(() => {
    if (suspendTools) gesture.current?.interrupt()
  }, [suspendTools])
  useEffect(() => () => gesture.current?.interrupt(), [])

  function replaceDraft(next: ImageDraft) {
    latestDraft.current = next
    setDraft(next)
  }
  function showDraft(edit: ImageEdit) {
    if (edit !== latestDraft.current.edit) replaceDraft({ ...latestDraft.current, edit })
  }
  function step(direction: HistoryDirection) {
    if (!tool || pending) return
    gesture.current?.complete()
    setLimitReached(false)
    replaceDraft(stepImageHistory(latestDraft.current, direction))
  }

  function choose(nextTool: ImageTool) {
    if (!bitmap || pending || gesture.current) return
    const startNew =
      !session || (!session.tool && !draft.undo && image.revision !== session.source.revision)
    if (startNew) replaceDraft(openImageDraft(image.edit))
    setLimitReached(false)
    setSession({ source: startNew ? image : session.source, tool: nextTool })
  }
  function focusPicture() {
    if (root.current?.contains(document.activeElement))
      picture.current?.focus({ preventScroll: true })
  }
  function finish() {
    gesture.current?.interrupt()
    replaceDraft(openImageDraft(image.edit))
    setSession(null)
    setLimitReached(false)
    setSaveState('idle')
    focusPicture()
  }

  function point(event: PointerEvent, rect: DOMRect): ImagePoint {
    return {
      x: view.x + Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * view.width,
      y: view.y + Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) * view.height
    }
  }
  function begin(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!tool || pending || event.button !== 0 || !event.isPrimary || gesture.current) return
    const canvas = event.currentTarget
    const bounds = canvas.getBoundingClientRect()
    const start = point(event.nativeEvent, bounds)
    const before = latestDraft.current.edit
    const remaining =
      maxCanvasImageStrokePoints -
      before.strokes.reduce((sum, stroke) => sum + stroke.points.length, 0)
    if (tool === 'pen' && remaining < 1) {
      setLimitReached(true)
      return
    }
    setLimitReached(false)
    const width = Math.min(
      Math.max(source.width, source.height),
      Math.max(1, (3 * view.width) / bounds.width)
    )
    let points = [start]
    const draw = () => showDraft({ ...before, strokes: [...before.strokes, { width, points }] })
    if (tool === 'pen') draw()
    gesture.current = trackCanvasImagePointer(
      canvas,
      event.nativeEvent,
      (input) => {
        const rect = canvas.getBoundingClientRect()
        if (tool === 'crop') {
          showDraft({
            ...before,
            crop: imageCropFromDrag(start, point(input, rect)) ?? before.crop
          })
          return
        }
        if (tool === 'rectangle') {
          const stroke = rectangleStroke(start, point(input, rect), width)
          if (stroke && stroke.points.length > remaining) {
            setLimitReached(true)
            return
          }
          showDraft(stroke ? { ...before, strokes: [...before.strokes, stroke] } : before)
          return
        }
        const added: ImagePoint[] = []
        let last = points[points.length - 1]!
        for (const sample of [...(input.getCoalescedEvents?.() ?? []), input]) {
          const next = point(sample, rect)
          if (last.x === next.x && last.y === next.y) continue
          if (points.length + added.length >= remaining) {
            setLimitReached(true)
            break
          }
          added.push(next)
          last = next
        }
        if (added.length) {
          points = points.concat(added)
          draw()
        }
      },
      (interrupted) => {
        gesture.current = null
        if (interrupted && tool !== 'pen') showDraft(before)
        else replaceDraft(recordImageGesture(latestDraft.current, before))
      }
    )
  }
  async function commit() {
    if (!session?.tool || pending || busy.current) return
    gesture.current?.complete()
    busy.current = true
    setSaveState('saving')
    try {
      await edit(session.source.revision, latestDraft.current.edit)
      replaceDraft(openImageDraft(latestDraft.current.edit))
      setSaveState('awaiting-refresh')
      focusPicture()
    } catch {
      setSaveState('failed')
    } finally {
      busy.current = false
    }
  }
  const crop = content.crop
  // Reveal the original around an existing crop while keeping its pixels at their canvas position.
  const frame = {
    width: view.width * source.scale,
    height: view.height * source.scale,
    left: tool === 'crop' ? -source.edit.crop.x * source.scale : 0,
    top: tool === 'crop' ? -source.edit.crop.y * source.scale : 0
  }
  return (
    <div
      className="canvas-image-node"
      style={tool ? frame : undefined}
      ref={root}
      data-editing={tool ?? undefined}
      data-shortcut-capture={tool ? '' : undefined}
      onKeyDownCapture={(event) => {
        const key = event.key.toLowerCase()
        if (event.key === 'Enter' && event.target === picture.current) {
          event.preventDefault()
          event.stopPropagation()
        } else if (
          tool &&
          !event.altKey &&
          !event.nativeEvent.isComposing &&
          (event.metaKey || event.ctrlKey) &&
          (key === 'z' || (key === 'y' && event.ctrlKey && !event.shiftKey))
        ) {
          event.preventDefault()
          event.stopPropagation()
          step(key === 'y' || event.shiftKey ? 'redo' : 'undo')
        } else if (event.key === 'Escape' && tool) {
          event.preventDefault()
          event.stopPropagation()
          if (!pending) finish()
        } else if (
          (event.key === 'Delete' || event.key === 'Backspace') &&
          event.target instanceof Element &&
          event.target.closest('[data-shortcut-capture]')
        ) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
    >
      <TooltipLabel
        content={t('canvas.image.openHint')}
        delayDuration={800}
        disabled={!!tool || !bitmap}
        dismissOnDragStart
      >
        <button
          ref={picture}
          type="button"
          className={'canvas-image-object' + (tool ? ' nodrag nopan' : '')}
          aria-label={t('canvas.image.edit')}
          aria-pressed={selected}
          aria-expanded={!!tool}
          aria-description={t(tool ? toolHints[tool] : 'canvas.image.openHint')}
          onDoubleClick={() => {
            if (!tool) choose('pen')
          }}
          onClick={(event) => {
            if (event.detail === 0 && !tool) choose('pen')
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
              />
              {tool === 'crop' && (crop.width !== full.width || crop.height !== full.height) && (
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
      </TooltipLabel>
      {children}
      <CanvasImageToolbar
        tool={tool}
        pending={pending}
        failed={saveState === 'failed'}
        limitReached={limitReached}
        viewport={viewport}
        frame={frame}
        controlScale={controlScale}
        choose={choose}
        canUndo={!!draft.undo}
        canRedo={!!draft.redo}
        step={step}
        save={commit}
        cancel={finish}
      />
      <CanvasImageIconButton
        icon="close"
        iconSize="60%"
        label={t('canvas.image.remove')}
        className="canvas-image-remove nodrag nopan"
        data-shortcut-capture=""
        style={{ width: Math.min(24 * controlScale, frame.width * 0.4, frame.height * 0.8) }}
        disabled={pending}
        onClick={(event) => {
          event.stopPropagation()
          void remove()
        }}
      />
    </div>
  )
}
