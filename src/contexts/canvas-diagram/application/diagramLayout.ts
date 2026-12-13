import type { DiagramContent, DiagramEdge, DiagramNode } from '../domain/Diagram'

const card = { width: 178, height: 64 }
const gap = 106
const step = card.width + gap
const rowGap = 62
const margin = 26
export const diagramHeadingHeight = 42
interface Box {
  x: number
  y: number
  width: number
  height: number
}
interface Group extends Box {
  label: string
}
interface Shape extends Box {
  item: DiagramNode
}
interface Link {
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
  parent?: DiagramNode
  size: { width: number; height: number }
}
interface Scene {
  offset?: number
  width: number
  height: number
  nodes: Shape[]
  groups: Group[]
  links: Link[]
  sequence: boolean
}

export function layoutDiagram(diagram: DiagramContent, parentId?: string): DiagramScene {
  const parent =
    parentId && diagram.nodes.some((node) => node.parentId === parentId)
      ? diagram.nodes.find((node) => node.id === parentId)
      : undefined
  const items = diagram.nodes.filter((node) => node.parentId === parent?.id)
  const ids = new Set(items.map((n) => n.id))
  const edges = diagram.edges.filter((e) => ids.has(e.from) && ids.has(e.to))
  const scene = diagram.kind === 'sequence' ? sequence(items, edges) : graph(items, edges)
  return {
    ...scene,
    parent,
    size: { width: Math.max(348, scene.width), height: scene.height + diagramHeadingHeight }
  }
}

function sequence(items: DiagramNode[], edges: DiagramEdge[]): Scene {
  const stride = 258
  const nodes = items.map((item, index) => ({
    item,
    x: margin + index * stride,
    y: margin + (items.some((n) => n.group) ? 24 : 0),
    ...card
  }))
  const top = (nodes[0]?.y ?? margin) + card.height
  const centers = new Map(nodes.map((n) => [n.item.id, n.x + card.width / 2]))
  const links = edges.map((edge, index): Link => {
    const a = centers.get(edge.from)!,
      b = centers.get(edge.to)!
    const y = top + 48 + index * 58
    const loop = a === b
    return {
      edge,
      y: y - 14,
      x: loop ? a + 55 : (a + b) / 2,
      labelWidth: loop ? 108 : stride - 34,
      route: loop
        ? [
            [a, y],
            [a + 78, y],
            [a + 88, y, a + 88, y + 10],
            [a + 88, y + 12],
            [a + 88, y + 22, a + 78, y + 22],
            [a + 5, y + 22]
          ]
        : [
            [a, y],
            [b + Math.sign(a - b) * 5, y]
          ]
    }
  })
  const groups = nodes.flatMap((n) =>
    n.item.group
      ? [{ label: n.item.group, x: n.x - 12, y: 12, width: card.width + 24, height: top }]
      : []
  )
  return {
    nodes,
    links,
    groups,
    width: Math.max(1, items.length) * stride - (stride - card.width) + 2 * margin,
    height: top + edges.length * 58 + margin + 12,
    sequence: true
  }
}

interface Block {
  items: DiagramNode[]
  rank: number
  incoming: Set<Block>
  outgoing: Set<Block>
}
// Collapse a named group into one column. A feedback relation must not keep a cycle waiting forever.
function rankBlocks(items: DiagramNode[], edges: DiagramEdge[]) {
  const blocks = new Map<string, Block>()
  const owners = new Map<string, Block>()
  for (const item of items) {
    const key = item.group ? 'group:' + item.group : item.id
    const block: Block = blocks.get(key) ?? {
      items: [],
      rank: 0,
      incoming: new Set(),
      outgoing: new Set()
    }
    block.items.push(item)
    blocks.set(key, block)
    owners.set(item.id, block)
  }
  for (const edge of edges) {
    const from = owners.get(edge.from)!,
      to = owners.get(edge.to)!
    if (from !== to) {
      from.outgoing.add(to)
      to.incoming.add(from)
    }
  }
  if (!edges.length) {
    // Without relations a compact grid communicates the absence of a reading order.
    const values = Array.from(blocks.values())
    const columnCount = Math.min(3, values.length)
    return Array.from({ length: columnCount }, (_, index) =>
      values.filter((_, i) => i % columnCount === index)
    )
  }
  const pending = new Set(blocks.values())
  while (pending.size) {
    const next = [...pending].sort((a, b) => a.incoming.size - b.incoming.size)[0]!
    pending.delete(next)
    for (const child of next.outgoing) {
      if (!pending.has(child)) continue
      child.incoming.delete(next)
      child.rank = Math.max(child.rank, next.rank + 1)
    }
  }
  const columns: Block[][] = []
  for (const block of blocks.values()) (columns[block.rank] ??= []).push(block)
  return columns
}

function graph(items: DiagramNode[], edges: DiagramEdge[]): Scene {
  const columns = rankBlocks(items, edges)
  const nodes: Shape[] = []
  const groups: Group[] = []
  const blockHeight = (b: Block) =>
    b.items.length * (card.height + rowGap) - rowGap + (b.items[0]?.group ? 50 : 0)
  const heights = columns.map((col) => col.reduce((h, b) => h + rowGap + blockHeight(b), -rowGap))
  const height = Math.max(card.height, ...heights)
  columns.forEach((column, index) => {
    const x = margin + index * step
    let y = margin + (height - heights[index]!) / 2
    for (const block of column) {
      const label = block.items[0]?.group
      if (label)
        groups.push({ label, x: x - 14, y, width: card.width + 28, height: blockHeight(block) })
      block.items.forEach((item, i) =>
        nodes.push({ item, x, y: y + (label ? 34 : 0) + i * (card.height + rowGap), ...card })
      )
      y += blockHeight(block) + rowGap
    }
  })
  const byId = new Map(nodes.map((n) => [n.item.id, n]))
  const targets = new Map<string, Set<string>>()
  const sources = new Map<string, Set<string>>()
  for (const { from, to } of edges) {
    if (byId.get(to)!.x - byId.get(from)!.x !== step) continue
    if (!targets.has(from)) targets.set(from, new Set())
    if (!sources.has(to)) sources.set(to, new Set())
    targets.get(from)!.add(to)
    sources.get(to)!.add(from)
  }
  let lanes = 0
  const direct = new Set<string>()
  const labelRows = new Map<number, number[]>()
  function labelY(x: number, y: number) {
    const used = labelRows.get(x) ?? []
    for (let i = 0; i <= (2 * (height + margin * 2)) / 24; i++) {
      const candidate = y + Math.ceil(i / 2) * 24 * (i % 2 === 1 ? 1 : -1)
      if (
        candidate < 12 ||
        candidate > height + margin * 2 - 12 ||
        used.some((other) => Math.abs(other - candidate) < 22)
      )
        continue
      used.push(candidate)
      labelRows.set(x, used)
      return candidate
    }
    return undefined
  }
  const links = edges.map((edge): Link => {
    const a = byId.get(edge.from)!,
      b = byId.get(edge.to)!
    const right = a.x + card.width,
      ay = a.y + card.height / 2,
      by = b.y + card.height / 2
    const link = { edge, labelWidth: gap - 12 }
    const key = JSON.stringify([edge.from, edge.to])
    const first = !direct.has(key)
    direct.add(key)
    if (first && b.x - a.x === step) {
      const x = right + gap / 2
      const incoming = [...sources.get(edge.to)!].sort(
        (left, right) => byId.get(left)!.y - byId.get(right)!.y
      )
      const endY =
        by +
        (incoming.indexOf(edge.from) - (incoming.length - 1) / 2) *
          Math.min(18, 36 / incoming.length)
      const mid = (ay + endY) / 2
      const branch = targets.get(edge.from)!.size > 1
      // Keep labels on the horizontal exits of a fork, away from the shared stem.
      const labelAt = branch ? endY - 15 : Math.abs(ay - endY) < 22 ? mid - 15 : mid
      const y = edge.label || edge.status ? labelY(x, labelAt) : mid
      if (y !== undefined && branch) {
        const fork = right + 24
        const radius = Math.min(11, Math.abs(endY - ay) / 2)
        const turn = Math.sign(endY - ay) * radius
        return {
          ...link,
          x: (fork + b.x) / 2,
          y,
          labelWidth: gap - 30,
          route: [
            [right, ay],
            [fork - radius, ay],
            [fork, ay, fork, ay + turn],
            [fork, endY - turn],
            [fork, endY, fork + radius, endY],
            [b.x - 5, endY]
          ]
        }
      }
      if (y !== undefined)
        return {
          ...link,
          x,
          y,
          route: [
            [right, ay],
            [x + 5, ay, x - 5, endY, b.x - 5, endY]
          ]
        }
    }
    if (first && a.x === b.x && b.y - a.y === card.height + rowGap) {
      const x = a.x + card.width / 2
      return {
        ...link,
        x,
        y: b.y - rowGap / 2 - 1,
        labelWidth: card.width - 16,
        route: [
          [x, a.y + card.height],
          [x, b.y - 5]
        ]
      }
    }
    if (first && a === b) {
      return {
        ...link,
        x: right + 38,
        y: ay - 34,
        labelWidth: 72,
        route: [
          [right, ay - 16],
          [right + 26, ay - 16],
          [right + 42, ay - 16, right + 42, ay],
          [right + 42, ay + 16, right + 26, ay + 16],
          [right + 5, ay + 16]
        ]
      }
    }
    // Reserve a track above the content for non-adjacent, reverse and repeated edges.
    const y = -36 * lanes++
    const leftToRight = a.x < b.x
    const start = leftToRight ? right : a.x,
      end = leftToRight ? b.x : b.x + card.width
    const direction = leftToRight ? 1 : -1
    const p = start + direction * 22,
      q = end - direction * 22
    const turn = Math.sign(q - p) * 10
    return {
      ...link,
      x: (p + q) / 2,
      y: y - 13,
      labelWidth: card.width,
      route: [
        [start, ay],
        [p, ay, p, ay - 18],
        [p, y + 10],
        [p, y, p + turn, y],
        [q - turn, y],
        [q, y, q, y + 10],
        [q, by - 18],
        [q, by, end - 5 * direction, by]
      ]
    }
  })
  const top = lanes * 36
  const extra = edges.some((e) => e.to === e.from) ? 58 : 0
  return {
    nodes: nodes.map((n) => ({ ...n, y: n.y + top })),
    groups: groups.map((g) => ({ ...g, y: g.y + top })),
    links: links.map((link) => ({ ...link, y: link.y + top })),
    sequence: false,
    width: Math.max(1, columns.length) * step - gap + margin * 2 + extra,
    height: height + margin * 2 + top,
    ...(top ? { offset: top } : {})
  }
}
