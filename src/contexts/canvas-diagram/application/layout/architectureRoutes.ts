import type { DiagramEdge } from '../../domain/Diagram'
import {
  rounded,
  labelWidth,
  type Box,
  type Point,
  type Shape,
  type Group,
  type Link
} from './geometry'

type Segment = [Point, Point]
const cx = (n: Box) => n.x + n.width / 2
const cy = (n: Box) => n.y + n.height / 2
export function intersects(a: Box, b: Box, pad = 0) {
  return (
    a.x < b.x + b.width + pad &&
    a.x + a.width + pad > b.x &&
    a.y < b.y + b.height + pad &&
    a.y + a.height + pad > b.y
  )
}
function rect([[a, b], [c, d]]: Segment) {
  return { x: Math.min(a, c), y: Math.min(b, d), width: Math.abs(a - c), height: Math.abs(b - d) }
}
function conflicts(a: Box, b: Box) {
  if (!intersects(a, b, 3)) return 0
  if ((a.width === 0) !== (b.width === 0)) return 148
  return Math.min(a.width + a.height, b.width + b.height) + 72
}

function endpoints(edges: DiagramEdge[], index: Map<string, Shape>) {
  const sides = new Map<string, { e: DiagramEdge; source: boolean; order: number }[]>()
  for (const e of edges) {
    const from = index.get(e.from)!,
      to = index.get(e.to)!
    if (from.x === to.x) continue
    for (const source of [true, false]) {
      const start = source ? from : to,
        end = source ? to : from
      const key = start.item.id + (start.x < end.x ? ':right' : ':left')
      const list = sides.get(key) ?? []
      list.push({
        e,
        source,
        order: cy(end) + (index.get(e.from)!.x > index.get(e.to)!.x ? 0.25 : 0)
      })
      sides.set(key, list)
    }
  }
  const positions = new Map<DiagramEdge, [number, number]>()
  for (const list of sides.values()) {
    list.sort((a, b) => a.order - b.order || Number(b.source) - Number(a.source))
    list.forEach(({ e, source }, i) => {
      const offset = (i - (list.length - 1) / 2) * Math.min(26, 42 / Math.max(1, list.length - 1))
      const pair = positions.get(e) ?? [0, 0]
      pair[source ? 0 : 1] = offset
      positions.set(e, pair)
    })
  }
  return positions
}

function labelPosition(
  parts: Box[],
  width: number,
  obstacles: Box[],
  lines: Box[],
  destination: Box,
  preferEnd: boolean
) {
  let best = { x: cx(parts[0]!), y: cy(parts[0]!), cost: Infinity }
  const horizontal = parts.some((p) => p.width >= width + 4)
  for (const part of parts) {
    if (part.width + part.height < 8) continue
    const penalty = preferEnd ? Math.abs(cy(part) - cy(destination)) * 0.6 : 0
    for (const offset of part.width ? [-15, 15, 0] : [0, -width / 2 - 6, width / 2 + 6]) {
      const x = cx(part) + (part.width ? 0 : offset),
        y = cy(part) + (part.width ? offset : 0)
      const box = { x: x - width / 2, y: y - 11, width, height: 22 }
      let cost =
        penalty +
        (part.width
          ? Math.max(0, width + 6 - part.width) * 0.7 + (offset === 0 ? 17 : 0)
          : horizontal
            ? 26
            : 0)
      if (obstacles.some((b) => intersects(box, b, 3))) cost += 10000
      if (lines.some((line) => intersects(box, line, 2))) cost += 160
      if (parts.some((other) => other !== part && intersects(box, other, 1))) cost += 18
      if (cost < best.cost) best = { x, y, cost }
      if (!cost) return best
    }
  }
  return best
}

// Rank a bounded set of orthogonal corridors. Separated column gutters provide
// a safe outer detour even when a middle column blocks all the short paths.
export function routeArchitecture(
  nodes: Shape[],
  groups: Group[],
  edges: DiagramEdge[],
  primary: Set<DiagramEdge>
) {
  const index = new Map(nodes.map((n) => [n.item.id, n]))
  const slots = endpoints(edges, index)
  const headers = groups.map((g) => ({
    ...g,
    width: labelWidth(g.label ?? '', 24, 0, g.width - 28),
    height: 30
  }))
  const occupied: Box[] = [...nodes, ...headers]
  const lines: Box[] = [],
    labels: Box[] = []
  const drawn = new Map<DiagramEdge, Link>()
  const sides = [0, 0]
  const bounds = [
    Math.min(...[...nodes, ...groups].map((n) => n.y)),
    Math.max(...[...nodes, ...groups].map((n) => n.y + n.height))
  ]
  const pairs = new Map<string, number>()
  const order = edges
    .slice()
    .sort(
      (a, b) =>
        Number(primary.has(b)) - Number(primary.has(a)) ||
        Math.abs(index.get(a.from)!.x - index.get(a.to)!.x) -
          Math.abs(index.get(b.from)!.x - index.get(b.to)!.x)
    )
  for (const edge of order) {
    const a = index.get(edge.from)!,
      b = index.get(edge.to)!
    const [start, end] = slots.get(edge) ?? [0, 0]
    const shown = !!edge.label || edge.status === 'proposed'
    const width = labelWidth(edge.label ?? '', edge.status === 'proposed' ? 80 : 14, 28, 172)
    const obstacles = occupied.filter((o) => o !== a && o !== b)
    const repeatKey = edge.from + ':' + edge.to
    const repeat = pairs.get(repeatKey) ?? 0
    pairs.set(repeatKey, repeat + 1)
    const fan = edges.filter((e) => e.from === edge.from && index.get(e.to)!.x === b.x).length > 1
    let winner: { cost: number; link: Link; parts: Box[]; side?: number } | undefined
    function tryPath(points: Point[], side?: number) {
      const path = points.filter(
        ([x, y], i) => !i || x !== points[i - 1]![0] || y !== points[i - 1]![1]
      )
      const parts = path.slice(1).map((p, i) => rect([path[i]!, p]))
      let cost = parts.length * 12
      for (const part of parts) {
        if (obstacles.some((o) => intersects(part, o, 5))) cost += 100000
        if (labels.some((l) => intersects(part, l, 4))) cost += 500
        cost += part.width + part.height
        for (const line of lines) cost += conflicts(part, line)
      }
      if (side !== undefined) cost += sides[side]! * 190 + (fan ? 4000 : 0)
      if (winner && cost >= winner.cost) return
      const label = shown
        ? labelPosition(parts, width, occupied.concat(labels), lines, b, fan)
        : { x: cx(parts[0]!), y: cy(parts[0]!), cost: 0 }
      cost += label.cost + (fan && Math.abs(label.y - cy(b)) > b.height / 2 ? 1000 : 0)
      if (!winner || cost < winner.cost)
        winner = {
          cost,
          side,
          parts,
          link: {
            edge,
            x: label.x,
            y: label.y,
            labelWidth: width,
            route: rounded(path),
            primary: primary.has(edge) && edge.variant !== 'async'
          }
        }
    }
    if (a === b) {
      const x = a.x + a.width,
        y = cy(a),
        dx = Math.max(42, width + 10) + repeat * 28
      tryPath([
        [x, y - 15],
        [x + dx, y - 15],
        [x + dx, y + 15],
        [x + 5, y + 15]
      ])
      tryPath([
        [a.x, y - 15],
        [a.x - dx, y - 15],
        [a.x - dx, y + 15],
        [a.x - 5, y + 15]
      ])
    } else if (a.x === b.x) {
      const dir = Math.sign(b.y - a.y)
      const pair = edges.some((e) => e.from === edge.to && e.to === edge.from)
      const x = cx(a) - (pair ? dir * a.width * 0.25 : 0)
      const fromY = dir > 0 ? a.y + a.height : a.y,
        toY = (dir > 0 ? b.y : b.y + b.height) - dir * 5
      if (!repeat)
        tryPath([
          [x, fromY],
          [x, toY]
        ])
      for (const sign of [1, -1]) {
        const port = sign > 0 ? a.x + a.width : a.x,
          rail = port + sign * (26 + repeat * 18)
        tryPath([
          [port, cy(a)],
          [rail, cy(a)],
          [rail, cy(b)],
          [port + 5 * sign, cy(b)]
        ])
      }
    } else {
      const sign = Math.sign(b.x - a.x)
      const x = sign > 0 ? a.x + a.width : a.x,
        z = (sign > 0 ? b.x : b.x + b.width) - sign * 5
      const y = cy(a) + start,
        w = cy(b) + end
      const left = x + sign * 26,
        right = z - sign * 26
      const mid = (x + z) / 2
      if (y === w)
        tryPath([
          [x, y],
          [z, w]
        ])
      else
        for (const pivot of fan
          ? [left, left + sign * 14, mid, right - sign * 14, right]
          : [mid, left, right]) {
          tryPath([
            [x, y],
            [pivot, y],
            [pivot, w],
            [z, w]
          ])
        }
      const exits = [Math.min(a.y, b.y) - 36, Math.max(a.y + a.height, b.y + b.height) + 36]
      for (const side of [0, 1]) {
        const dir = side ? 1 : -1
        const outer = bounds[side]! + dir * (36 + sides[side]! * 36)
        for (const h of new Set([exits[side]!, outer])) {
          tryPath(
            [
              [x, y],
              [left, y],
              [left, h],
              [right, h],
              [right, w],
              [z, w]
            ],
            side
          )
          const p = a.x + a.width * 0.72,
            q = b.x + b.width * 0.72
          const startY = side ? a.y + a.height : a.y,
            endY = side ? b.y + b.height : b.y
          tryPath(
            [
              [p, startY],
              [p, h],
              [q, h],
              [q, endY + dir * 5]
            ],
            side
          )
        }
      }
    }
    const result = winner!
    if (result.side !== undefined) sides[result.side] = sides[result.side]! + 1
    drawn.set(edge, result.link)
    lines.push(...result.parts)
    if (shown)
      labels.push({ x: result.link.x - width / 2, y: result.link.y - 11, width, height: 22 })
  }
  return edges.map((e) => drawn.get(e)!)
}
