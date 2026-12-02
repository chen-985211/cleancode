import {
  ArrowUUpLeftIcon,
  CheckIcon,
  CropIcon,
  PencilSimpleIcon,
  XIcon
} from '@phosphor-icons/react'
import type { ButtonHTMLAttributes, CSSProperties } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'

export type ImageTool = 'crop' | 'pen'
export interface ImageToolbarViewport {
  nodeLeft: number
  nodeTop: number
  width: number
  height: number
}

interface Props {
  tool?: ImageTool
  ready: boolean
  pending: boolean
  failed: boolean
  controlScale: number
  viewport: ImageToolbarViewport
  frame: { left: number; top: number; width: number; height: number }
  choose(tool: ImageTool): void
  save(): Promise<void>
  cancel(): void
  remove(): Promise<void>
}

function ToolButton({
  label,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} {...props} />
}

export function CanvasImageToolbar({
  tool,
  ready,
  pending,
  failed,
  controlScale,
  viewport,
  frame,
  choose,
  save,
  cancel,
  remove
}: Props) {
  const { t } = useI18n()
  const left = viewport.nodeLeft + frame.left / controlScale
  const top = viewport.nodeTop + frame.top / controlScale
  const right = left + frame.width / controlScale
  const bottom = top + frame.height / controlScale
  if (left >= viewport.width || right <= 0 || top >= viewport.height || bottom <= 0) return null

  // A 32px toolbar needs another 4px of clearance from the image.
  const placement = top >= 36 ? 'above' : bottom + 36 <= viewport.height ? 'below' : 'inside'
  const style = {
    '--image-control-scale': controlScale,
    '--image-room-left': right - 4 + 'px',
    '--image-room-right': viewport.width - right - 4 + 'px',
    '--image-tools-y':
      (placement === 'above' ? -4 : placement === 'below' ? 4 : Math.max(4, 4 - top)) + 'px'
  } as CSSProperties

  return (
    <div
      className="canvas-image-tools nodrag nopan"
      role="group"
      aria-label={t('canvas.image.tools')}
      data-shortcut-capture=""
      data-placement={placement}
      aria-busy={pending}
      style={style}
    >
      {tool && (
        <>
          <ToolButton label={t('common.cancel')} disabled={pending} onClick={cancel}>
            <ArrowUUpLeftIcon />
          </ToolButton>
          <ToolButton
            label={t('canvas.image.save')}
            className="canvas-image-confirm"
            aria-disabled={pending}
            onClick={() => void save()}
          >
            <CheckIcon weight="bold" />
          </ToolButton>
        </>
      )}
      <ToolButton
        label={t('canvas.image.crop')}
        aria-pressed={tool === 'crop'}
        disabled={!ready || pending}
        onClick={() => choose('crop')}
      >
        <CropIcon />
      </ToolButton>
      <ToolButton
        label={t('canvas.image.pen')}
        aria-pressed={tool === 'pen'}
        disabled={!ready || pending}
        onClick={() => choose('pen')}
      >
        <PencilSimpleIcon />
      </ToolButton>
      <ToolButton
        label={t('canvas.image.remove')}
        className="canvas-image-remove"
        disabled={pending}
        onClick={(event) => {
          event.stopPropagation()
          void remove()
        }}
      >
        <XIcon />
      </ToolButton>
      {failed && (
        <span className="canvas-image-error" role="alert">
          {t('canvas.image.saveFailed')}
        </span>
      )}
    </div>
  )
}
