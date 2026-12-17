import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { diagramHeadingHeight, type DiagramScene } from '../application/diagramLayout'
import { placeDiagramReport, placeDiagramTools } from './diagramToolPlacement'

export interface DiagramViewport {
  x: number
  y: number
  zoom: number
  width: number
  height: number
  safeArea: () => { x: number; y: number; width: number; height: number }
}

interface Props {
  scene: DiagramScene
  toolsLeft?: number
  deleteAnchor?: { x: number; y: number }
  anchor?: DiagramScene['nodes'][number]
  viewport?: DiagramViewport
  children: ReactNode
  report?: ReactNode
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

// The floating controls stay at reading size while the workbench moves beneath them.
export function DiagramPanel({
  scene,
  anchor,
  deleteAnchor,
  toolsLeft,
  viewport,
  report,
  children
}: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(92)
  const [toolbar, setToolbar] = useState({ width: Infinity, height: 44 })
  const [safe, setSafe] = useState<{ x: number; y: number; width: number; height: number }>()
  const measure = viewport?.safeArea
  const { x, y, zoom } = viewport ?? { x: 0, y: 0, zoom: 1 }
  const area = safe ?? {
    x: 0,
    y: 0,
    width: viewport?.width ?? scene.size.width,
    height: viewport?.height ?? scene.size.height + height
  }
  const drawing = { x, y, width: scene.size.width * zoom, height: scene.size.height * zoom }
  const tools =
    toolsLeft !== undefined && safe
      ? placeDiagramTools(safe, drawing, x + toolsLeft * zoom, { height, toolbar })
      : undefined
  const compact = tools?.compact
  useLayoutEffect(() => {
    if (!measure || !panel.current) return
    const element = panel.current
    setSafe(measure())
    const read = () => {
      if (toolsLeft === undefined) {
        setHeight(element.offsetHeight)
        return
      }
      // Separate natural sizes prevent a shorter toolbar from making the full
      // panel appear to fit on the next resize. Measure only the controls.
      const height = element.scrollHeight + element.offsetHeight - element.clientHeight
      if (compact) setToolbar({ width: element.offsetWidth, height })
      else setHeight(height)
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    if (toolsLeft !== undefined && element.firstElementChild)
      observer.observe(element.firstElementChild)
    return () => observer.disconnect()
  }, [measure, viewport?.width, viewport?.height, compact, toolsLeft])

  const width = Math.min(area.width, anchor ? 540 : 360)
  const right = area.x + area.width
  const bottom = area.y + area.height
  const centerX =
    x +
    zoom *
      (anchor
        ? (scene.size.width - scene.width) / 2 + anchor.x + anchor.width / 2
        : (deleteAnchor?.x ?? 0))
  const centerY =
    y +
    zoom * (anchor ? diagramHeadingHeight + anchor.y + anchor.height / 2 : diagramHeadingHeight / 2)
  const available = anchor
    ? Math.max(centerY - area.y, bottom - centerY) - (anchor.height * zoom) / 2 - 10
    : area.height
  const maxHeight = Math.min(area.height, Math.max(100, available))
  const start = x + 12 * zoom
  const end = x + (scene.size.width - 12) * zoom
  const preferredLeft =
    end - start >= width
      ? clamp(centerX - width / 2, start, end - width)
      : x + (scene.size.width * zoom - width) / 2
  const left = clamp(preferredLeft, area.x, right - width)
  const below = y + scene.size.height * zoom + 4
  const above = y - height - 8
  // Prefer clear space outside the whole drawing. On large diagrams use the edge
  // farthest from the active shape so the selection itself remains visible.
  const top = !anchor
    ? clamp(y + (deleteAnchor?.y ?? diagramHeadingHeight) * zoom, area.y, bottom - height)
    : below + height <= bottom
      ? Math.max(area.y, below)
      : above >= area.y
        ? Math.min(above, bottom - height)
        : centerY < (area.y + bottom) / 2
          ? bottom - height
          : area.y
  const hidden =
    viewport &&
    (end < 0 || start > viewport.width || drawing.y + drawing.height < 0 || y > viewport.height)
  const scale = 'scale(' + 1 / zoom + ')'
  const placement =
    report &&
    placeDiagramReport(area, drawing, {
      x: tools?.left ?? left,
      y: tools?.top ?? top,
      width: tools?.width ?? width,
      height: Math.min(compact ? toolbar.height : height, tools?.maxHeight ?? maxHeight)
    })
  return (
    <>
      <div
        ref={panel}
        className="diagram-panel nodrag nopan"
        data-compact={compact || undefined}
        style={{
          left: ((tools?.left ?? left) - x) / zoom,
          top: ((tools?.top ?? top) - y) / zoom,
          width: compact ? 'max-content' : (tools?.width ?? width),
          maxWidth: compact ? area.width : undefined,
          maxHeight: tools?.maxHeight ?? maxHeight,
          visibility: hidden ? 'hidden' : undefined,
          transform: scale
        }}
      >
        {children}
      </div>
      {placement && (
        <div
          className="diagram-report nodrag nopan nowheel"
          data-wide={placement.wide || undefined}
          style={{
            left: (placement.left - x) / zoom,
            top: (placement.top + (placement.alignBottom ? placement.maxHeight : 0) - y) / zoom,
            width: placement.width,
            maxHeight: placement.maxHeight,
            visibility: hidden ? 'hidden' : undefined,
            transform: scale + (placement.alignBottom ? ' translateY(-100%)' : '')
          }}
        >
          {report}
        </div>
      )}
    </>
  )
}
