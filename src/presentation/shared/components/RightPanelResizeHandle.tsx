import { useRef, type PointerEvent, type Ref } from 'react'

interface ResizeActions {
  readonly onResize: (size: number) => void
  readonly onReset: () => void
}

export interface RightPanelSize extends ResizeActions {
  readonly width: number
  readonly minWidth: number
  readonly maxWidth: number
}

type HandleBounds =
  | (RightPanelSize & { readonly edge?: 'left' | 'right' })
  | (ResizeActions & {
      readonly edge: 'top'
      readonly height: number
      readonly minHeight: number
      readonly maxHeight: number
    })

export function RightPanelResizeHandle({
  ref,
  className,
  controls,
  label,
  onResize,
  onReset,
  ...bounds
}: HandleBounds & {
  readonly ref?: Ref<HTMLDivElement>
  readonly className: string
  readonly controls: string
  readonly label: string
}) {
  const drag = useRef<{ pointerId: number; coordinate: number; size: number } | null>(null)
  const fromTop = bounds.edge === 'top'
  const [size, min, max] = fromTop
    ? [bounds.height, bounds.minHeight, bounds.maxHeight]
    : [bounds.width, bounds.minWidth, bounds.maxWidth]
  const axis = fromTop ? 'clientY' : 'clientX'
  const backward = fromTop ? 'ArrowUp' : 'ArrowLeft'
  const forward = fromTop ? 'ArrowDown' : 'ArrowRight'
  const growthDirection = bounds.edge === 'right' ? 1 : -1

  function resize(value: number) {
    const next = Math.round(Math.min(max, Math.max(min, value)))
    if (next !== size) onResize(next)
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
      aria-orientation={fromTop ? 'horizontal' : 'vertical'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={size}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return
        event.preventDefault()
        drag.current = { pointerId: event.pointerId, coordinate: event[axis], size }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (start && start.pointerId === event.pointerId)
          resize(start.size + (event[axis] - start.coordinate) * growthDirection)
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        if (event.key !== backward && event.key !== forward) return
        event.preventDefault()
        resize(size + (event.key === forward ? 16 : -16) * growthDirection)
      }}
    />
  )
}
