import type { DiagramEdge, DiagramNode } from '../../domain/Diagram'
import { labelWidth, rounded, type Scene, type Shape } from './geometry'

// Preserve the authored order when some events have no common time base.
// Unknown values are never assigned an artificial duration or timestamp.
function clockScene(items: DiagramNode[], edges: DiagramEdge[], bars: boolean): Scene {
  const timed = items.every((n) => n.timing)
  const ordered = timed ? [...items].sort((a, b) => a.timing!.startMs - b.timing!.startMs) : items
  const extent = Math.max(
    1,
    ...items.map((n) => (n.timing ? n.timing.startMs + (n.timing.durationMs ?? 0) : 0))
  )
  const track = 360
  const left = edges.length ? 158 + edges.length * 14 : 24
  const nameWidth = Math.max(198, ...items.map((n) => labelWidth(n.label, 40, 0, 322)))
  const height = items.some((n) => n.status === 'proposed') ? 98 : 78
  const nodes: Shape[] = ordered.map((item, i) => ({
    item,
    x: bars ? left : left + 154,
    y: 28 + i * (height + 14),
    width: bars ? nameWidth + track + 28 : nameWidth + 40,
    height,
    branch: i,
    clock: bars
      ? {
          x: nameWidth + (track * (item.timing?.startMs ?? 0)) / extent,
          width: (track * (item.timing?.durationMs ?? 0)) / extent
        }
      : { x: left + 126, width: 0 }
  }))
  const lookup = new Map(nodes.map((n) => [n.item.id, n]))
  const links = edges.map((edge, i) => {
    const a = lookup.get(edge.from)!,
      b = lookup.get(edge.to)!
    const x = left - 18 - i * 14,
      y = a.y + height / 2 - (a === b ? 12 : 0),
      to = b.y + height / 2 + (a === b ? 12 : 0)
    return {
      edge,
      route: rounded([
        [a.x, y],
        [x, y],
        [x, to],
        [b.x - 5, to]
      ]),
      x: 80,
      y: (y + to) / 2,
      labelWidth: 134
    }
  })
  return {
    nodes,
    groups: [],
    links,
    width: nodes[0]!.x + nodes[0]!.width + 24,
    height: nodes.at(-1)!.y + height + 28
  }
}
export function timeline(items: DiagramNode[], edges: DiagramEdge[]) {
  return clockScene(items, edges, false)
}
export function waterfall(items: DiagramNode[], edges: DiagramEdge[]) {
  return clockScene(items, edges, true)
}
