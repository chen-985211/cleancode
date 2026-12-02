import { ArrowUUpLeftIcon, CheckIcon, CropIcon, PencilSimpleIcon } from '@phosphor-icons/react'
import type { ButtonHTMLAttributes, CSSProperties } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { AnchoredSurfaceMotion } from '../../../presentation/shared/components/SurfaceMotion'

export type ImageTool = 'crop' | 'pen'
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
  save(): Promise<void>
  cancel(): void
}

function ToolButton({
  label,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} {...props} />
}

export function CanvasImageToolbar({
  tool,
  pending,
  failed,
  controlScale,
  viewport,
  frame,
  choose,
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
          aria-pressed={tool === 'crop'}
          disabled={pending}
          onClick={() => choose('crop')}
        >
          <CropIcon />
        </ToolButton>
        <ToolButton
          label={t('canvas.image.pen')}
          aria-pressed={tool === 'pen'}
          disabled={pending}
          onClick={() => choose('pen')}
        >
          <PencilSimpleIcon />
        </ToolButton>
        <ToolButton
          label={t('common.cancel')}
          className="canvas-image-cancel"
          disabled={pending}
          onClick={cancel}
        >
          <ArrowUUpLeftIcon />
        </ToolButton>
        <ToolButton
          label={t('canvas.image.save')}
          aria-disabled={pending}
          onClick={() => void save()}
        >
          <CheckIcon weight="bold" />
        </ToolButton>
        {failed && (
          <span className="canvas-image-error" role="alert">
            {t('canvas.image.saveFailed')}
          </span>
        )}
      </AnchoredSurfaceMotion>
    </div>
  )
}
