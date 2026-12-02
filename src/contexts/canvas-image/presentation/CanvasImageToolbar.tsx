import { motion, type HTMLMotionProps } from 'motion/react'
import type { CSSProperties } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { AnchoredSurfaceMotion } from '../../../presentation/shared/components/SurfaceMotion'
import {
  WorkbenchIcon,
  type WorkbenchIconRole
} from '../../../presentation/shared/components/WorkbenchIcons'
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

function ToolButton({
  label,
  icon,
  onClick,
  ...props
}: HTMLMotionProps<'button'> & { label: string; icon: WorkbenchIconRole }) {
  const enabled =
    !props.disabled && props['aria-disabled'] !== true && props['aria-disabled'] !== 'true'
  return (
    <motion.button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      onClick={enabled ? onClick : undefined}
      initial="rest"
      animate="rest"
      whileHover={enabled ? 'hover' : undefined}
      whileFocus={enabled ? 'hover' : undefined}
    >
      <WorkbenchIcon role={icon} animated />
    </motion.button>
  )
}

export function CanvasImageToolbar({
  tool,
  pending,
  failed,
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
  const left = viewport.nodeLeft + frame.left / controlScale
  const top = viewport.nodeTop + frame.top / controlScale
  const right = left + frame.width / controlScale
  const bottom = top + frame.height / controlScale
  if (left >= viewport.width || right <= 0 || top >= viewport.height || bottom <= 0) return null

  // A 32px toolbar needs another 4px of clearance from the image.
  const placement = bottom + 36 <= viewport.height ? 'below' : top >= 36 ? 'above' : 'inside'
  const center = (left + right) / 2
  const style = {
    '--image-control-scale': controlScale,
    '--image-min-x': 4 - center + 'px',
    '--image-room-right': viewport.width - center - 4 + 'px',
    '--image-tools-y':
      (placement === 'below'
        ? 4
        : placement === 'above'
          ? -4
          : Math.min(-4, viewport.height - bottom - 4)) + 'px'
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
        className="canvas-image-tools anchored-surface-motion"
        role="group"
        aria-label={t('canvas.image.tools')}
        data-shortcut-capture=""
        data-side={placement === 'below' ? 'bottom' : 'top'}
        aria-busy={pending}
      >
        <ToolButton
          label={t('canvas.image.crop')}
          icon="crop"
          aria-pressed={tool === 'crop'}
          disabled={pending}
          onClick={() => choose('crop')}
        />
        <ToolButton
          label={t('canvas.image.pen')}
          icon="edit"
          aria-pressed={tool === 'pen'}
          disabled={pending}
          onClick={() => choose('pen')}
        />
        <ToolButton
          label={t('canvas.image.rectangle')}
          icon="rectangle"
          aria-pressed={tool === 'rectangle'}
          disabled={pending}
          onClick={() => choose('rectangle')}
        />
        <ToolButton
          label={t('canvas.image.undo')}
          icon="undo"
          className="canvas-image-tool-divider"
          disabled={pending}
          aria-disabled={!canUndo}
          onClick={() => step('undo')}
        />
        <ToolButton
          label={t('canvas.image.redo')}
          icon="redo"
          disabled={pending}
          aria-disabled={!canRedo}
          onClick={() => step('redo')}
        />
        <ToolButton
          label={t('common.cancel')}
          icon="close"
          className="canvas-image-tool-divider"
          disabled={pending}
          onClick={cancel}
        />
        <ToolButton
          label={t('canvas.image.save')}
          icon="confirm"
          aria-disabled={pending}
          onClick={() => void save()}
        />
        {failed && (
          <span className="canvas-image-error" role="alert">
            {t('canvas.image.saveFailed')}
          </span>
        )}
      </AnchoredSurfaceMotion>
    </div>
  )
}
