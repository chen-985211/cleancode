import type { DiagramEdge, DiagramNode } from '../../domain/Diagram'
import { cyclePadding, fit, labelWidth, type Shape, type Group } from './geometry'
import { dependencyComponents, tiers } from './ranks'
import { connect } from './routes'

type Size = { width: number; height: number }
interface Arrangement {
  horizontal?: boolean
  gap: number
  spacing: number
  size: (item: DiagramNode) => Size
  cycles?: { cyclic: Set<string>; component: Map<string, string> }
}

// A cycle occupies one contiguous run in a tier. Keep its caption between
// the inbound connectors and include the surround in the scene footprint.
function cycleBands(row: Shape[], component: Map<string, string>): Group[] {
  const members = new Map<string, Shape[]>()
  for (const node of row) {
    if (!node.cyclic) continue
    const id = component.get(node.item.id)!
    const band = members.get(id) ?? []
    band.push(node)
    members.set(id, band)
  }
  return [...members.values()].map((nodes) => {
    const first = nodes[0]!
    const last = nodes.at(-1)!
    const top = Math.min(...nodes.map((n) => n.y))
    const bottom = Math.max(...nodes.map((n) => n.y + n.height))
    const x = first.x - cyclePadding.side
    const captionX = (first.x + first.width + (nodes[1]?.x ?? first.x)) / 2 - x
    return {
      x,
      y: top - cyclePadding.top,
      width: last.x + last.width + cyclePadding.side - x,
      height: bottom - top + cyclePadding.top + cyclePadding.bottom,
      cycle: { members: nodes.map((n) => n.item.id), captionX }
    }
  })
}

function arrange(layers: DiagramNode[][], edges: DiagramEdge[], settings: Arrangement) {
  const { horizontal = false, gap, spacing, size, cycles } = settings
  const rows: Shape[][] = layers.map((row) =>
    row.map((item) => ({
      item,
      x: 0,
      y: 0,
      ...size(item),
      cyclic: cycles?.cyclic.has(item.id)
    }))
  )
  let offset = 0
  for (const row of rows) {
    const extent = Math.max(...row.map((n) => (horizontal ? n.width : n.height)))
    const across = row.reduce(
      (length, n) => length + (horizontal ? n.height : n.width) + spacing,
      -spacing
    )
    let cursor = -across / 2
    for (const n of row) {
      n.x = horizontal ? offset + (extent - n.width) / 2 : cursor
      n.y = horizontal ? cursor : offset + (extent - n.height) / 2
      cursor += (horizontal ? n.height : n.width) + spacing
    }
    offset += extent + gap
  }
  const links = connect(rows, edges, horizontal)
  if (cycles) {
    for (const link of links) {
      const { from, to } = link.edge
      link.cyclic = cycles.component.get(from) === cycles.component.get(to)
    }
  }
  return fit(rows.flat(), links, cycles && rows.flatMap((row) => cycleBands(row, cycles.component)))
}

export function flow(items: DiagramNode[], edges: DiagramEdge[]) {
  return arrange(tiers(items, edges), edges, {
    gap: 66,
    spacing: 68,
    size: ({ shape, status, label }) =>
      shape === 'decision'
        ? { width: 210, height: 108 }
        : shape === 'start' || shape === 'end'
          ? { width: labelWidth(label, 42, 136, 210), height: status === 'proposed' ? 64 : 56 }
          : { width: labelWidth(label, 72, 162, 254), height: status === 'proposed' ? 74 : 62 }
  })
}
export function state(items: DiagramNode[], edges: DiagramEdge[]) {
  return arrange(tiers(items, edges), edges, {
    horizontal: true,
    gap: 100,
    spacing: 86,
    size: ({ shape, status, label }) =>
      (shape === 'start' || shape === 'end') && status !== 'proposed'
        ? { width: 28, height: 28 }
        : { width: labelWidth(label, 44, 120, 192), height: status === 'proposed' ? 64 : 56 }
  })
}
function memberWidth(n: DiagramNode) {
  return Math.max(
    labelWidth(n.label, 76, 224, 350),
    ...(n.fields ?? []).map((f) => labelWidth(f.name + (f.type ?? ''), f.key ? 99 : 58, 0, 350)),
    ...(n.methods ?? []).map((m) => labelWidth(m, 42, 0, 350))
  )
}
function memberHeight(item: DiagramNode) {
  return (
    56 + (item.status === 'proposed' ? 18 : 0) + Math.max(1, item.fields?.length ?? 0) * 24 + 12
  )
}
export function entities(items: DiagramNode[], edges: DiagramEdge[]) {
  // Order by cardinality, preserving both endpoint annotations on the original edge.
  const hierarchy = edges.map((e) =>
    e.fromCardinality?.endsWith('*') && e.toCardinality && !e.toCardinality.endsWith('*')
      ? { from: e.to, to: e.from }
      : e
  )
  return arrange(tiers(items, hierarchy), edges, {
    horizontal: true,
    gap: 124,
    spacing: 84,
    size: (item) => ({ width: memberWidth(item), height: memberHeight(item) })
  })
}
export function classes(items: DiagramNode[], edges: DiagramEdge[]) {
  // Generalization points to the superclass, which belongs above its children.
  const hierarchy = edges.map((e) =>
    e.relation === 'inheritance' || e.relation === 'realization' ? { from: e.to, to: e.from } : e
  )
  return arrange(tiers(items, hierarchy), edges, {
    gap: 80,
    spacing: 80,
    size: (item) => ({
      width: memberWidth(item),
      height: memberHeight(item) + Math.max(1, item.methods?.length ?? 0) * 24 + 12
    })
  })
}
export function dependency(items: DiagramNode[], edges: DiagramEdge[]) {
  const { component, cyclic } = dependencyComponents(items, edges)
  return arrange(tiers(items, edges, component), edges, {
    cycles: { cyclic, component },
    gap: 92,
    spacing: 96,
    size: (item) => ({
      width: labelWidth(item.label, 68, 152, 224),
      height: item.status === 'proposed' ? 64 : 54
    })
  })
}

export function swimlane(items: DiagramNode[], edges: DiagramEdge[]) {
  const owners = [...new Set(items.map((n) => n.group ?? ''))]
  const columns = tiers(items, edges)
  const captions = new Set(edges.filter((e) => e.label || e.status === 'proposed').map((e) => e.to))
  let cursor = 122
  const slotsByColumn = columns.map((column, rank) => {
    if (rank) cursor += column.some((n) => captions.has(n.id)) ? 104 : 58
    const width = Math.max(...column.map((n) => labelWidth(n.label, 36, 128, 188)))
    const x = cursor
    cursor += width
    return { x, width }
  })
  // Parallel work in one lane needs separate slots, not overlapping steps.
  const counts = columns.map((column) =>
    owners.map((owner) => column.filter((n) => (n.group ?? '') === owner).length)
  )
  const heights = owners.map((_, lane) => Math.max(...counts.map((c) => c[lane]!)) * 84 + 20)
  const groups: Group[] = owners.map((label, i) => ({
    lane: true,
    label,
    x: 0,
    y: heights.slice(0, i).reduce((a, b) => a + b, 0),
    width: cursor + 20,
    height: heights[i]! - 4
  }))
  const rows = columns.map((column, rank) => {
    const slots = owners.map(() => 0)
    return column
      .map((item) => {
        const index = owners.indexOf(item.group ?? '')
        const group = groups[index]!
        const slot = slots[index]!
        slots[index] = slot + 1
        const cy = group.y + group.height / 2 + (slot - (counts[rank]![index]! - 1) / 2) * 84
        return { item, branch: index, ...slotsByColumn[rank]!, y: cy - 30, height: 60 }
      })
      .sort((a, b) => a.y - b.y)
  })
  return fit(rows.flat(), connect(rows, edges, true), groups)
}
