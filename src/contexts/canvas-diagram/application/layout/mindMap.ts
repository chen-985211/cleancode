import type { DiagramEdge, DiagramNode } from '../../domain/Diagram'
import { fit, labelWidth, rounded, type Shape, type Link } from './geometry'

// A directed spanning forest gives every topic one position. Cross-links, cycles
// and additional roots stay visible without cloning topics or inventing edges.
export function mindMap(items: DiagramNode[], edges: DiagramEdge[]) {
  const byId = new Map(items.map((n) => [n.id, n]))
  const children = new Map(items.map((n) => [n.id, [] as DiagramNode[]]))
  const parents = new Set(edges.map((e) => e.to))
  const roots: DiagramNode[] = []
  const seen = new Set<string>()
  const branches = new Set<DiagramEdge>()
  for (const item of [...items.filter((n) => !parents.has(n.id)), ...items]) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    roots.push(item)
    const pending = [item]
    for (const node of pending) {
      for (const e of edges) {
        if (e.from !== node.id || seen.has(e.to)) continue
        const child = byId.get(e.to)!
        children.get(node.id)!.push(child)
        branches.add(e)
        pending.push(child)
        seen.add(e.to)
      }
    }
  }
  const weights = new Map<string, number>()
  function measure(n: DiagramNode): number {
    const weight = Math.max(
      1,
      children.get(n.id)!.reduce((sum, item) => sum + measure(item), 0)
    )
    weights.set(n.id, weight)
    return weight
  }
  const nodes: Shape[] = []
  const row = 76
  const topics = new Map<string, number>()
  const annotated = new Set(
    [...branches].filter((e) => e.label || e.status === 'proposed').map((e) => e.to)
  )
  function place(
    items: DiagramNode[],
    depth: number,
    side: number,
    center: number,
    origin: number,
    branch?: number
  ) {
    let y = center - items.reduce((sum, c) => sum + weights.get(c.id)! * row, 0) / 2
    for (const item of items) {
      const span = weights.get(item.id)! * row
      const cy = y + span / 2
      const width = labelWidth(item.label, 36, depth === 1 ? 104 : 80, 184)
      const height = item.status === 'proposed' ? 68 : depth === 1 ? 50 : 48
      const gap = annotated.has(item.id) ? 108 : depth === 1 ? 68 : 52
      const start = origin + side * gap
      const x = side > 0 ? start : start - width
      const color = branch ?? topics.get(item.id)
      nodes.push({ item, depth, branch: color, x, y: cy - height / 2, width, height })
      place(children.get(item.id)!, depth + 1, side, cy, start + side * width, color)
      y += span
    }
  }
  let offset = 0
  for (const root of roots) {
    measure(root)
    const left: DiagramNode[] = [],
      right: DiagramNode[] = []
    let l = 0,
      r = 0
    for (const [index, topic] of children.get(root.id)!.entries()) {
      topics.set(topic.id, index)
      const weight = weights.get(topic.id)!
      if (l < r) {
        left.push(topic)
        l += weight
      } else {
        right.push(topic)
        r += weight
      }
    }
    const height = Math.max(l, r, 1) * row
    const center = offset + height / 2
    const width = labelWidth(root.label, 56, 148, 208)
    nodes.push({ item: root, depth: 0, x: -width / 2, y: center - 34, width, height: 68 })
    place(left, 1, -1, center, -width / 2)
    place(right, 1, 1, center, width / 2)
    offset += height + 32
  }
  const anchor = (n: Shape) => n.y + ((n.depth ?? 0) > 1 ? n.height - 1 : n.height / 2)
  const positions = new Map(nodes.map((n) => [n.item.id, n]))
  let secondary = 0
  const links = edges.map((edge): Link => {
    const a = positions.get(edge.from)!,
      b = positions.get(edge.to)!
    const ay = anchor(a),
      by = anchor(b)
    const right = b.x > a.x
    const x1 = right ? a.x + a.width : a.x,
      x2 = right ? b.x : b.x + b.width
    if (branches.has(edge)) {
      const x = (x1 + x2) / 2
      return {
        edge,
        x,
        y: ay * 0.22 + by * 0.78 - 13,
        labelWidth: 86,
        route: [
          [x1, ay],
          [x, ay, x, by, x2, by]
        ]
      }
    }
    const top = -32 - secondary++ * 36
    const start = a.x + a.width + 18,
      end = b.x + b.width + 36
    return {
      edge,
      x: (start + end) / 2,
      y: top - 13,
      labelWidth: 140,
      route: rounded([
        [a.x + a.width, ay - 10],
        [start, ay - 10],
        [start, top],
        [end, top],
        [end, by + 10],
        [b.x + b.width + 5, by + 10]
      ])
    }
  })
  return fit(nodes, links)
}
