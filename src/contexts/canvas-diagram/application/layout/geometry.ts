import type { DiagramEdge, DiagramKind, DiagramNode } from '../../domain/Diagram'
export interface Box {
  x: number
  y: number
  width: number
  height: number
}
export interface Group extends Box {
  lane?: boolean
  label?: string
  cycle?: { members: string[]; captionX: number }
}
export interface Shape extends Box {
  clock?: { x: number; width: number }
  depth?: number
  branch?: number
  cyclic?: boolean
  item: DiagramNode
}
export interface Link {
  primary?: boolean
  cyclic?: boolean
  edge: DiagramEdge
  // Start, followed by straight segments or quadratic/cubic curves in workspace units.
  route: (
    | [number, number]
    | [number, number, number, number]
    | [number, number, number, number, number, number]
  )[]
  x: number
  y: number
  labelWidth: number
}
export interface DiagramScene extends Scene {
  kind: DiagramKind
  parent?: DiagramNode
  size: { width: number; height: number }
}
export interface Scene {
  offset?: number
  width: number
  height: number
  nodes: Shape[]
  groups: Group[]
  links: Link[]
}

export type Point = [number, number]
export const cyclePadding = { top: 30, bottom: 16, side: 16 }

// Layout also runs without a DOM. Reserve full cells for wide glyphs and
// cap the estimate so long identifiers can wrap without stretching a tier.
export function labelWidth(label: string, padding: number, min: number, max: number) {
  const width = Array.from(label).reduce((sum, c) => sum + (c.charCodeAt(0) > 255 ? 15 : 8), 0)
  return Math.min(max, Math.max(min, Math.ceil((width + padding) / 4) * 4))
}

export function cardSize(item: DiagramNode) {
  const width = Math.max(
    labelWidth(item.label, 74, 152, 270),
    labelWidth([item.subtitle, item.tag].filter(Boolean).join('   '), 78, 0, 270)
  )
  const wrap = labelWidth(item.label, 66, 0, 1000) > width
  return {
    width,
    height:
      62 +
      (item.status === 'proposed' ? 14 : 0) +
      (item.subtitle || item.tag ? (wrap ? 22 : 10) : 0)
  }
}
export function rounded(points: Point[]): Link['route'] {
  const vertices = points.filter(
    ([x, y], i) => !i || x !== points[i - 1]![0] || y !== points[i - 1]![1]
  )
  const result: Link['route'] = [vertices[0]!]
  for (let i = 1; i < vertices.length - 1; i++) {
    const [x, y] = vertices[i]!
    const [a, b] = vertices[i - 1]!
    const [c, d] = vertices[i + 1]!
    const radius = Math.min(10, Math.hypot(x - a, y - b) / 2, Math.hypot(x - c, y - d) / 2)
    result.push(
      [x + Math.sign(a - x) * radius, y + Math.sign(b - y) * radius],
      [x, y, x + Math.sign(c - x) * radius, y + Math.sign(d - y) * radius]
    )
  }
  result.push(vertices.at(-1)!)
  return result
}

// Shapes, line control points and labels all contribute to the footprint. This
// keeps automatic placement, the viewport and rendering on the same geometry.
export function fit(nodes: Shape[], links: Link[], groups: Group[] = []): Scene {
  const boxes: Box[] = [...nodes, ...groups]
  for (const link of links) {
    for (const point of link.route) {
      for (let i = 0; i < point.length; i += 2)
        boxes.push({ x: point[i]!, y: point[i + 1]!, width: 0, height: 0 })
    }
    if (link.edge.label || link.edge.status === 'proposed') {
      boxes.push({
        x: link.x - link.labelWidth / 2,
        y: link.y - 12,
        width: link.labelWidth,
        height: 24
      })
    }
  }
  const padding = 24
  const dx = padding - Math.min(...boxes.map((b) => b.x))
  const dy = padding - Math.min(...boxes.map((b) => b.y))
  const shift = <T extends { x: number; y: number }>(box: T) => ({
    ...box,
    x: box.x + dx,
    y: box.y + dy
  })
  return {
    width: Math.ceil(Math.max(...boxes.map((b) => b.x + b.width)) + dx + padding),
    height: Math.ceil(Math.max(...boxes.map((b) => b.y + b.height)) + dy + padding),
    nodes: nodes.map(shift),
    groups: groups.map(shift),
    links: links.map((link) => ({
      ...shift(link),
      route: link.route.map((p) => p.map((v, i) => v + (i % 2 ? dy : dx)) as Link['route'][number])
    }))
  }
}
