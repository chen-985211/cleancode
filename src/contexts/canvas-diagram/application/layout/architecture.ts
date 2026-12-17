import type { DiagramEdge, DiagramNode } from '../../domain/Diagram'
import { tiers } from './ranks'
import { cardSize, fit, labelWidth, type Shape, type Group } from './geometry'
import { routeArchitecture } from './architectureRoutes'

// Condense groups for ranking. Leave explicit returns out of forward rank constraints.
function columnsOf(items: DiagramNode[], edges: DiagramEdge[]) {
  const groups = new Map(items.map((n) => [n.id, n.group ? 'group:' + n.group : n.id]))
  const forward = edges.filter((e) => e.variant !== 'return')
  const columns = tiers(items, forward, groups).map((row) => {
    const blocks = new Map<string, DiagramNode[]>()
    for (const item of row) {
      const key = groups.get(item.id)!
      const block = blocks.get(key) ?? []
      block.push(item)
      blocks.set(key, block)
    }
    return [...blocks.values()]
  })
  if (!edges.length && columns[0]!.length > 1) {
    const count = Math.min(3, columns[0]!.length)
    return Array.from({ length: count }, (_, i) => columns[0]!.filter((_, j) => j % count === i))
  }
  return columns
}

// Only forward edges participate in automatic path selection. Preserve the original
// edge order for both tie breaking and callers that address an edge by index.
function backbone(columns: DiagramNode[][][], edges: DiagramEdge[]) {
  const ranks = new Map(columns.flat(2).map((n, i) => [n.id, i]))
  const score = new Map<string, number>(),
    prev = new Map<string, DiagramEdge>()
  let end = '',
    best = 0
  for (const col of columns)
    for (const n of col.flat()) {
      for (const e of edges) {
        if (e.to !== n.id || ranks.get(e.from)! >= ranks.get(e.to)! || e.variant === 'return')
          continue
        const value =
          (score.get(e.from) ?? 0) +
          (e.variant === 'primary'
            ? 100
            : e.variant === 'async' || e.status === 'proposed'
              ? 0.1
              : 1)
        if (value <= (score.get(n.id) ?? 0)) continue
        score.set(n.id, value)
        prev.set(n.id, e)
        if (value > best) {
          end = n.id
          best = value
        }
      }
    }
  const path = new Set<DiagramEdge>()
  while (prev.has(end)) {
    const edge = prev.get(end)!
    path.add(edge)
    end = edge.from
  }
  const explicit = edges.filter((e) => e.variant === 'primary')
  return explicit.length ? new Set(explicit) : path
}

export function architecture(items: DiagramNode[], edges: DiagramEdge[]) {
  const columns = columnsOf(items, edges)
  const primary = backbone(columns, edges)
  const spine = new Set([...primary].flatMap((e) => [e.from, e.to]))
  const nodes: Shape[] = [],
    groups: Group[] = []
  let cursor = 0
  for (const column of columns) {
    const members = column.flat(),
      ids = new Set(members.map((n) => n.id))
    const width = Math.max(
      ...members.map((n) => Math.max(cardSize(n).width, labelWidth(n.group ?? '', 44, 0, 262)))
    )
    let y = 0
    const columnNodes: Shape[] = [],
      frames: Group[] = []
    for (const block of column) {
      const label = block[0]!.group
      const top = y
      if (label) y += 37
      for (const item of block) {
        const size = cardSize(item)
        columnNodes.push({ item, x: cursor, y, width, height: size.height })
        y += size.height + 64
      }
      y -= 64
      if (label) {
        y += 14
        frames.push({ label, x: cursor - 14, y: top, width: width + 28, height: y - top })
      }
      y += 56
    }
    const anchor = columnNodes.find((n) => spine.has(n.item.id))
    const shift = anchor ? anchor.y + anchor.height / 2 : (y - 56) / 2
    for (const n of columnNodes) nodes.push({ ...n, y: n.y - shift })
    for (const g of frames) groups.push({ ...g, y: g.y - shift })
    const clearance = edges
      .filter((e) => ids.has(e.from) !== ids.has(e.to))
      .map((e) => labelWidth(e.label ?? '', e.status === 'proposed' ? 116 : 56, 0, 216))
    cursor += width + Math.max(112, ...clearance)
  }
  return fit(nodes, routeArchitecture(nodes, groups, edges, primary), groups)
}
