import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { diagramHeadingHeight, type DiagramScene } from '../application/diagramLayout'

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
  deleteAnchor?: { x: number; y: number }
  anchor?: DiagramScene['nodes'][number]
  viewport?: DiagramViewport
  children: ReactNode
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

// The floating controls stay at reading size while the workbench moves beneath them.
export function DiagramPanel({ scene, anchor, deleteAnchor, viewport, children }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(92)
  const [safe, setSafe] = useState<{ x: number; y: number; width: number; height: number }>()
  const measure = viewport?.safeArea
  useLayoutEffect(() => {
    if (!measure || !panel.current) return
    const element = panel.current
    const read = () => setHeight(element.offsetHeight)
    setSafe(measure())
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [measure, viewport?.width, viewport?.height])
  const { x, y, zoom } = viewport ?? { x: 0, y: 0, zoom: 1 }
  const area = safe ?? {
    x: 0,
    y: 0,
    width: viewport?.width ?? scene.size.width,
    height: viewport?.height ?? scene.size.height + height
  }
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
  return (
    <div
      ref={panel}
      className="diagram-panel nodrag nopan"
      style={{
        left: (left - x) / zoom,
        top: (top - y) / zoom,
        width,
        maxHeight,
        visibility:
          viewport &&
          (end < 0 ||
            start > viewport.width ||
            y + scene.size.height * zoom < 0 ||
            y > viewport.height)
            ? 'hidden'
            : undefined,
        transform: 'scale(' + 1 / zoom + ')'
      }}
    >
      {children}
    </div>
  )
}
