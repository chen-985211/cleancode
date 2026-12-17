import type { DiagramEdge, DiagramNode } from '../../domain/Diagram'
import { cardSize, labelWidth, type Link, type Scene } from './geometry'

const margin = 26

function selfCall(edge: DiagramEdge, axis: number, row: number, stride: number): Link {
  const center = row + 10
  const top = center - 14
  const bottom = center + 14
  const stem = axis + 11
  const labelOffset = 36
  const width =
    edge.label || edge.status === 'proposed'
      ? labelWidth(
          edge.label ?? '',
          edge.status === 'proposed' ? 108 : 48,
          0,
          stride - labelOffset - 12
        )
      : 0
  return {
    edge,
    x: axis + labelOffset + width / 2,
    y: center,
    labelWidth: width,
    // Horizontal tangents keep the sender dot and return arrow on the same lifeline.
    route: [
      [axis, top],
      [stem, top],
      [stem + 18, top, stem + 18, bottom, stem, bottom],
      [axis + 5, bottom]
    ]
  }
}

export function sequence(items: DiagramNode[], edges: DiagramEdge[]): Scene {
  const sizes = items.map(cardSize)
  const card = {
    width: Math.max(164, ...sizes.map((s) => s.width)),
    height: Math.max(64, ...sizes.map((s) => s.height))
  }
  const stride = Math.max(
    card.width + 54,
    ...edges.map((e) => labelWidth(e.label ?? '', 78, 0, 340))
  )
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
    if (a === b) return selfCall(edge, a, y, stride)
    return {
      edge,
      y: y - 16,
      x: (a + b) / 2,
      labelWidth: stride - 34,
      route: [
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
    width: Math.max(
      Math.max(1, items.length) * stride - (stride - card.width) + 2 * margin,
      ...links.map((link) => link.x + link.labelWidth / 2 + margin)
    ),
    height: top + edges.length * 58 + margin + 12
  }
}
