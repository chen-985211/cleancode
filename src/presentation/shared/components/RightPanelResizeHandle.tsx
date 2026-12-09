import { useRef, type PointerEvent, type Ref } from 'react'

export interface RightPanelSize {
  readonly width: number
  readonly minWidth: number
  readonly maxWidth: number
  readonly onResize: (width: number) => void
  readonly onReset: () => void
}

export function RightPanelResizeHandle({
  ref,
  className,
  edge = 'left',
  controls,
  label,
  width,
  minWidth,
  maxWidth,
  onResize,
  onReset
}: RightPanelSize & {
  readonly ref?: Ref<HTMLDivElement>
  readonly className: string
  readonly edge?: 'left' | 'right'
  readonly controls: string
  readonly label: string
}) {
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null)
  const growthDirection = edge === 'right' ? 1 : -1

  function resize(value: number) {
    const next = Math.round(Math.min(maxWidth, Math.max(minWidth, value)))
    if (next !== width) onResize(next)
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === event.pointerId) drag.current = null
  }

  return (
    <div
      ref={ref}
      className={className}
      role="separator"
      tabIndex={0}
      aria-controls={controls}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={width}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return
        event.preventDefault()
        drag.current = { pointerId: event.pointerId, x: event.clientX, width }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (start && start.pointerId === event.pointerId)
          resize(start.width + (event.clientX - start.x) * growthDirection)
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        resize(width + (event.key === 'ArrowRight' ? 16 : -16) * growthDirection)
      }}
    />
  )
}
