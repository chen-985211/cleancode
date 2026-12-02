import { useMemo, useState, type CSSProperties } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { AnchoredSurfaceMotion } from '../../../presentation/shared/components/SurfaceMotion'
import { CanvasImageIconButton } from './CanvasImageIconButton'
import type { HistoryDirection } from './canvasImageEditHistory'

export type ImageTool = 'crop' | 'pen' | 'rectangle'
export interface ImageToolbarViewport {
  nodeLeft: number
  nodeTop: number
  width: number
  height: number
}

interface Props {
  tool: ImageTool | null
  pending: boolean
  failed: boolean
  limitReached: boolean
  controlScale: number
  viewport: ImageToolbarViewport
  frame: { left: number; top: number; width: number; height: number }
  choose(tool: ImageTool): void
  canUndo: boolean
  canRedo: boolean
  step(direction: HistoryDirection): void
  save(): Promise<void>
  cancel(): void
}

export function CanvasImageToolbar({
  tool,
  pending,
  failed,
  limitReached,
  controlScale,
  viewport,
  frame,
  choose,
  canUndo,
  canRedo,
  step,
  save,
  cancel
}: Props) {
  const { t } = useI18n()
  const { left: x, top: y, width, height } = frame
  const editing = useMemo(
    () => tool && { tool, x, y, width, height, pending, failed, limitReached, canUndo, canRedo },
    [tool, x, y, width, height, pending, failed, limitReached, canUndo, canRedo]
  )
  // The editor can restore the committed crop before the toolbar has finished fading out.
  const [lastEditing, setLastEditing] = useState(editing)
  if (editing && editing !== lastEditing) setLastEditing(editing)
  const shown = editing ?? lastEditing
  if (!shown) return null

  const left = viewport.nodeLeft + shown.x / controlScale
  const top = viewport.nodeTop + shown.y / controlScale
  const right = left + shown.width / controlScale
  const bottom = top + shown.height / controlScale
  if (left >= viewport.width || right <= 0 || top >= viewport.height || bottom <= 0) return null

  // A 32px toolbar needs another 4px of clearance from the image.
  const placement = bottom + 36 <= viewport.height ? 'below' : top >= 36 ? 'above' : 'inside'
  const center = (left + right) / 2
  const style = {
    left: shown.x - x + shown.width / 2,
    top: shown.y - y + (placement === 'above' ? 0 : shown.height),
    '--image-control-scale': controlScale,
    '--image-min-x': 4 - center + 'px',
    '--image-room-right': viewport.width - center - 4 + 'px',
    '--image-inside-offset': Math.min(-4, viewport.height - bottom - 4) + 'px'
  } as CSSProperties

  return (
    <div
      className="canvas-image-tools-anchor nodrag nopan"
      data-placement={placement}
      style={style}
    >
      <AnchoredSurfaceMotion
        open={!!tool}
        springPreset="anchored"
        onExitComplete={() => setLastEditing(null)}
        className="canvas-image-tools"
        role="group"
        aria-label={t('canvas.image.tools')}
        data-shortcut-capture=""
        aria-busy={shown.pending}
      >
        <CanvasImageIconButton
          label={t('canvas.image.crop')}
          icon="crop"
          aria-pressed={shown.tool === 'crop'}
          disabled={shown.pending}
          onClick={() => choose('crop')}
        />
        <CanvasImageIconButton
          label={t('canvas.image.pen')}
          icon="edit"
          aria-pressed={shown.tool === 'pen'}
          disabled={shown.pending}
          onClick={() => choose('pen')}
        />
        <CanvasImageIconButton
          label={t('canvas.image.rectangle')}
          icon="rectangle"
          aria-pressed={shown.tool === 'rectangle'}
          disabled={shown.pending}
          onClick={() => choose('rectangle')}
        />
        <CanvasImageIconButton
          label={t('canvas.image.undo')}
          icon="undo"
          className="canvas-image-tool-divider"
          disabled={shown.pending}
          aria-disabled={!shown.canUndo}
          onClick={() => step('undo')}
        />
        <CanvasImageIconButton
          label={t('canvas.image.redo')}
          icon="redo"
          disabled={shown.pending}
          aria-disabled={!shown.canRedo}
          onClick={() => step('redo')}
        />
        <CanvasImageIconButton
          label={t('common.cancel')}
          icon="close"
          className="canvas-image-tool-divider"
          disabled={shown.pending}
          onClick={cancel}
        />
        <CanvasImageIconButton
          label={t('canvas.image.save')}
          icon="confirm"
          aria-disabled={shown.pending}
          onClick={() => void save()}
        />
        {(shown.failed || shown.limitReached) && (
          <span
            className={shown.failed ? 'canvas-image-error' : 'canvas-image-notice'}
            role="alert"
          >
            {t(shown.failed ? 'canvas.image.saveFailed' : 'canvas.image.drawingLimit')}
          </span>
        )}
      </AnchoredSurfaceMotion>
    </div>
  )
}
