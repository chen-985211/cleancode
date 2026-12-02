import { XIcon } from '@phosphor-icons/react'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import type { CanvasImage, ImageEdit, ImagePoint } from '../application/CanvasImages'
import { imageCropFromDrag } from './canvasImageInteraction'
import { CanvasImageBitmap } from './CanvasImageBitmap'
import { CanvasImageToolbar, type ImageTool, type ImageToolbarViewport } from './CanvasImageToolbar'
import { trackCanvasImagePointer } from './trackCanvasImagePointer'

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
  const [draft, setDraft] = useState(image.edit)
  // Pointer samples and an immediate Save must read the same edit, even between React renders.
  const latestDraft = useRef(image.edit)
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
  const content = tool ? draft : image.edit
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

  function showDraft(next: ImageEdit) {
    latestDraft.current = next
    setDraft(next)
  }

  function choose(nextTool: ImageTool) {
    if (!bitmap || pending || gesture.current) return
    const startNew = !session || (!session.tool && draft === session.source.edit)
    if (startNew) showDraft(image.edit)
    setSession({ source: startNew ? image : session.source, tool: nextTool })
  }
  function focusPicture() {
    if (root.current?.contains(document.activeElement))
      picture.current?.focus({ preventScroll: true })
  }
  function finish() {
    gesture.current?.interrupt()
    setSession(null)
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
    const before = latestDraft.current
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
        const added: ImagePoint[] = []
        let last = points[points.length - 1]!
        for (const sample of [...(input.getCoalescedEvents?.() ?? []), input]) {
          const next = point(sample, rect)
          if (last.x === next.x && last.y === next.y) continue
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
        if (interrupted && tool === 'crop') showDraft(before)
      }
    )
  }
  async function commit() {
    if (!session?.tool || pending || busy.current) return
    gesture.current?.complete()
    busy.current = true
    setSaveState('saving')
    try {
      await edit(session.source.revision, latestDraft.current)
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
        if (event.key === 'Escape' && tool) {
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
      <button
        ref={picture}
        type="button"
        className={'canvas-image-object' + (tool ? ' nodrag nopan' : '')}
        aria-label={t('canvas.image.edit')}
        aria-pressed={selected}
        aria-expanded={!!tool}
        title={tool ? undefined : t('canvas.image.openHint')}
        aria-description={t(
          tool === 'crop'
            ? 'canvas.image.cropHint'
            : tool === 'pen'
              ? 'canvas.image.penHint'
              : 'canvas.image.openHint'
        )}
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
      {children}
      <CanvasImageToolbar
        tool={tool}
        pending={pending}
        failed={saveState === 'failed'}
        viewport={viewport}
        frame={frame}
        controlScale={controlScale}
        choose={choose}
        save={commit}
        cancel={finish}
      />
      <button
        type="button"
        className="canvas-image-remove nodrag nopan"
        data-shortcut-capture=""
        style={{ width: Math.min(24 * controlScale, frame.width * 0.4, frame.height * 0.8) }}
        aria-label={t('canvas.image.remove')}
        title={t('canvas.image.remove')}
        disabled={pending}
        onClick={(event) => {
          event.stopPropagation()
          void remove()
        }}
      >
        <XIcon aria-hidden="true" size="60%" weight="bold" />
      </button>
    </div>
  )
}
