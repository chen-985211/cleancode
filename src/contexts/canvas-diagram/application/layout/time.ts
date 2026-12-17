import type { DiagramEdge, DiagramNode } from '../../domain/Diagram'
import { labelWidth, rounded, type Scene, type Shape } from './geometry'

// Keep each label on its own vertical connector. Put short spans closest to
// the events and reuse that space for spans with disjoint rows.
function routeColumns(ordered: DiagramNode[], edges: DiagramEdge[]) {
  const rows = new Map(ordered.map((item, i) => [item.id, i]))
  const spans = edges.map((edge) => {
    const a = rows.get(edge.from)!
    const b = rows.get(edge.to)!
    const proposed = edge.status === 'proposed'
    return {
      edge,
      start: Math.min(a, b),
      end: Math.max(a, b),
      width: edge.label || proposed ? labelWidth(edge.label ?? '', proposed ? 76 : 18, 32, 134) : 0,
      x: 0
    }
  })
  const columns: (typeof spans)[] = []
  for (const span of [...spans].sort((a, b) => a.end - a.start - (b.end - b.start))) {
    const free = columns.find((column) =>
      column.every((other) => other.end < span.start || other.start > span.end)
    )
    if (free) free.push(span)
    else columns.push([span])
  }
  let left = 24
  for (const column of columns.reverse()) {
    const width = Math.max(...column.map((span) => span.width))
    for (const span of column) span.x = left + width / 2
    left += width + 18
  }
  return { left, spans }
}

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
  const { left, spans } = routeColumns(ordered, edges)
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
  const links = spans.map(({ edge, x, width }) => {
    const a = lookup.get(edge.from)!,
      b = lookup.get(edge.to)!
    // Leave the horizontal midline clear for timeline timestamps.
    const inset = a === b ? -24 : bars ? 0 : Math.sign(b.y - a.y) * 18
    const y = a.y + height / 2 + inset,
      to = b.y + height / 2 - inset
    return {
      edge,
      route: rounded([
        [a.x, y],
        [x, y],
        [x, to],
        [b.x - 5, to]
      ]),
      x,
      y: (y + to) / 2,
      labelWidth: width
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
