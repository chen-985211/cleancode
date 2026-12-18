import type { DiagramContent, DiagramKind, DiagramNode, DiagramEdge } from '../domain/Diagram'
import { intersects } from './layout/architectureRoutes'
import { labelWidth, type Box, type DiagramScene, type Scene } from './layout/geometry'
import { timeline, waterfall } from './layout/time'
import { architecture } from './layout/architecture'
import { sequence } from './layout/sequence'
import { mindMap } from './layout/mindMap'
import { flow, state, swimlane, entities, classes, dependency } from './layout/layered'

export type { DiagramScene } from './layout/geometry'
export const diagramHeadingHeight = 42
const layouts = {
  timeline,
  waterfall,
  architecture,
  sequence,
  flow,
  'mind-map': mindMap,
  state,
  swimlane,
  er: entities,
  class: classes,
  dependency
} satisfies Record<DiagramKind, (items: DiagramNode[], edges: DiagramEdge[]) => Scene>

export function layoutDiagram(diagram: DiagramContent, parentId?: string): DiagramScene {
  const parent =
    parentId && diagram.nodes.some((node) => node.parentId === parentId)
      ? diagram.nodes.find((node) => node.id === parentId)
      : undefined
  const items = diagram.nodes.filter((node) => node.parentId === parent?.id)
  const ids = new Set(items.map((n) => n.id))
  const edges = diagram.edges.filter((e) => ids.has(e.from) && ids.has(e.to))
  const kind = diagram.kind ?? 'architecture'
  const scene = layouts[kind](items, edges)
  return {
    ...scene,
    kind,
    parent,
    size: { width: Math.max(348, scene.width), height: scene.height + diagramHeadingHeight }
  }
}

// These are bounded, non-blocking authoring diagnostics. Never record a title,
// source code or user question; report stable node IDs for the next revision.
export function diagramLayoutIssues(content: DiagramContent) {
  const issues = new Set<string>()
  for (const parent of new Set(content.nodes.map((n) => n.parentId))) {
    const { nodes, links, offset = 0, kind } = layoutDiagram(content, parent)
    const boxes: Box[] = [...nodes]
    for (const [i, n] of nodes.entries()) {
      if (nodes.slice(i + 1).some((b) => intersects(n, b))) issues.add('node-overlap:' + n.item.id)
      if (n.width > 32 && labelWidth(n.item.label, 0, 0, 2000) > (n.width - 28) * 2)
        issues.add('node-text:' + n.item.id)
    }
    for (const link of links) {
      const { from, to, status, label } = link.edge
      const id = from + '->' + to
      if (label || status === 'proposed') {
        const width = labelWidth(label ?? '', status === 'proposed' ? 70 : 12, 20, 1024)
        if (width > link.labelWidth + 4) issues.add('edge-text:' + id)
        const box = {
          x: link.x - Math.min(width, link.labelWidth) / 2,
          y: link.y - 10,
          width: Math.min(width, link.labelWidth),
          height: 20
        }
        if (boxes.some((b) => intersects(b, box))) issues.add('label-overlap:' + id)
        boxes.push(box)
      }
      if (kind === 'architecture') {
        let [x, y] = link.route[0]!
        for (const part of link.route.slice(1)) {
          const u = part.at(-2)!,
            v = part.at(-1)!
          const box = {
            x: Math.min(x, u),
            y: Math.min(y, v) + offset,
            width: Math.abs(x - u),
            height: Math.abs(y - v)
          }
          if (nodes.some((n) => n.item.id !== from && n.item.id !== to && intersects(n, box)))
            issues.add('edge-through-node:' + id)
          x = u
          y = v
        }
      }
    }
  }
  return [...issues].slice(0, 20)
}
