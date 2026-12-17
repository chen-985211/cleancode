import type { DiagramEdge } from '../../domain/Diagram'
import { cyclePadding, rounded, type Link, type Point, type Shape } from './geometry'

// Work in (across, along) coordinates: forward is down for steps, right for
// tables, states and lanes. Leave the center of each gutter for turning.
export function connect(rows: Shape[][], edges: DiagramEdge[], horizontal: boolean): Link[] {
  const point = (across: number, along: number): Point =>
    horizontal ? [along, across] : [across, along]
  const boxes = rows.flatMap((row, rank) =>
    row.map((n, index) => {
      const [x, y] = point(n.x, n.y)
      const [width, height] = point(n.width, n.height)
      return {
        id: n.item.id,
        rank,
        index,
        x,
        y,
        width,
        height,
        cx: x + width / 2,
        cy: y + height / 2
      }
    })
  )
  const lookup = new Map(boxes.map((b) => [b.id, b]))
  const limits = rows.map((row) => ({
    before: Math.min(
      ...row.map((n) => (horizontal ? n.x : n.y - (n.cyclic ? cyclePadding.top : 0)))
    ),
    after: Math.max(
      ...row.map((n) =>
        horizontal ? n.x + n.width : n.y + n.height + (n.cyclic ? cyclePadding.bottom : 0)
      )
    )
  }))
  const left = Math.min(...boxes.map((b) => b.x))
  const right = Math.max(...boxes.map((b) => b.x + b.width))
  const center = (left + right) / 2
  const tracks = [0, 0]
  const used = new Set<string>()
  const labels: { x: number; y: number; width: number }[] = []
  const inPorts = new Map<string, string[]>()
  for (const { from, to } of edges) {
    if (Math.abs(lookup.get(from)!.rank - lookup.get(to)!.rank) !== 1) continue
    const ports = inPorts.get(to) ?? []
    if (!ports.includes(from)) ports.push(from)
    inPorts.set(to, ports)
  }
  for (const ports of inPorts.values()) ports.sort((a, b) => lookup.get(a)!.cx - lookup.get(b)!.cx)
  return edges.map((edge) => {
    const a = lookup.get(edge.from)!,
      b = lookup.get(edge.to)!
    const key = JSON.stringify([edge.from, edge.to])
    const first = !used.has(key)
    used.add(key)
    const direction = Math.sign(b.rank - a.rank)
    const paired = edges.some((e) => e.from === b.id && e.to === a.id)
    function route(points: Point[], label: Point, labelWidth: number): Link {
      const [x, y] = label
      const name = edge.label ?? ''
      const width = Math.min(
        labelWidth,
        16 +
          Array.from(name).reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 13 : 8), 0) +
          (edge.status === 'proposed' ? 62 : 0)
      )
      let labelY = y
      if (name || edge.status === 'proposed') {
        // Try the two sides of the connector before considering a further row.
        for (let i = 0; i <= labels.length * 2 + 2; i++) {
          const candidate = y + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 24
          if (
            !labels.some(
              (l) => Math.abs(l.x - x) < (l.width + width) / 2 + 4 && Math.abs(l.y - candidate) < 23
            )
          ) {
            labelY = candidate
            break
          }
        }
        labels.push({ x, y: labelY, width })
      }
      return { edge, route: rounded(points), x, y: labelY, labelWidth }
    }
    if (a === b && first) {
      // Loop on the side perpendicular to the reading direction so a
      // transition never masks a normal incoming or outgoing arrow.
      const sign = horizontal ? -1 : 1
      const side = a.cx + (sign * a.width) / 2
      const bend = side + sign * 38
      const spread = Math.min(23, a.height / 4)
      return route(
        [
          point(side, a.cy - spread),
          point(bend, a.cy - spread),
          point(bend, a.cy + spread),
          point(side + sign * 5, a.cy + spread)
        ],
        point(bend + sign * (horizontal ? 15 : 44), a.cy),
        horizontal ? 138 : 80
      )
    }
    if (first && direction) {
      const start = direction === 1 ? a.y + a.height : a.y
      const end = direction === 1 ? b.y : b.y + b.height
      const exit = direction === 1 ? limits[a.rank]!.after : limits[a.rank]!.before
      const entry = direction === 1 ? limits[b.rank]!.before : limits[b.rank]!.after
      if (Math.abs(b.rank - a.rank) === 1) {
        const ports = inPorts.get(b.id)!
        const shift =
          (ports.indexOf(a.id) - (ports.length - 1) / 2) *
          Math.min(horizontal ? 18 : 36, (b.width - 26) / ports.length)
        const delta = paired ? -direction * Math.min(14, a.width / 4, b.width / 4) : 0
        const bx = b.cx + (paired ? delta : shift)
        // When a centered source shares its target, move its exit port
        // with the entry port instead of drawing a tiny dogleg.
        const ax = a.cx === b.cx && Math.abs(bx - a.cx) < a.width / 2 - 10 ? bx : a.cx + delta
        const mid = (exit + entry) / 2
        const turn = Math.abs(bx - ax) < 1 ? mid : exit + (entry - exit) * 0.42
        const points = [
          point(ax, start),
          point(ax, turn),
          point(bx, turn),
          point(bx, end - direction * 5)
        ]
        const arm = Math.abs(bx - ax)
        if (!horizontal && !paired && arm >= 100) {
          return route(points, point((ax + bx) / 2, turn - direction * 14), Math.min(148, arm - 20))
        }
        const label = horizontal
          ? point((ax + bx) / 2 - (paired ? direction : 1) * 13, mid)
          : point(paired ? bx - direction * 52 : bx, mid + direction * 13)
        return route(points, label, horizontal ? Math.abs(exit - entry) - 16 : 148)
      }
    }
    if (first && a.rank === b.rank && Math.abs(a.index - b.index) === 1) {
      const sign = Math.sign(b.cx - a.cx)
      const start = sign === 1 ? a.x + a.width : a.x
      const end = sign === 1 ? b.x : b.x + b.width
      const cy = a.cy - sign * 12
      return route(
        [point(start, cy), point(end - sign * 5, cy)],
        point((start + end) / 2, cy - sign * 12),
        horizontal ? 108 : Math.abs(end - start) - 8
      )
    }
    // A feedback edge leaves the row through a gutter, avoiding intermediate nodes.
    const sign = (a.cx + b.cx) / 2 < center ? -1 : 1
    const side = sign === 1 ? 1 : 0
    const track = tracks[side]!
    tracks[side] = track + 1
    const outside =
      (sign === 1 ? right : left) +
      sign * ((horizontal ? 38 : 75) + track * (horizontal ? 32 : 132))
    const outer = (node: typeof a) =>
      sign === 1 ? node.index === rows[node.rank]!.length - 1 : node.index === 0
    if (direction && outer(a) && outer(b)) {
      return route(
        [
          point(a.cx + (sign * a.width) / 2, a.cy),
          point(outside, a.cy),
          point(outside, b.cy),
          point(b.cx + sign * (b.width / 2 + 5), b.cy)
        ],
        point(outside, (a.cy + b.cy) / 2),
        horizontal ? 156 : 124
      )
    }
    const before = limits[a.rank]!.before - 24
    const after = limits[b.rank]!.after + 24
    return route(
      [
        point(a.cx, a.y),
        point(a.cx, before),
        point(outside, before),
        point(outside, after),
        point(b.cx, after),
        point(b.cx, b.y + b.height + 5)
      ],
      point(outside, (before + after) / 2),
      horizontal ? 156 : 124
    )
  })
}
