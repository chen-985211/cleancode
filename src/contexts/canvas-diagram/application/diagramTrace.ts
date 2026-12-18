import type { DiagramScene } from './diagramLayout'
import type { DiagramNode, DiagramEdge } from './CanvasDiagrams'
export type Role = NonNullable<DiagramNode['shape']>
export type Trace = { mode: 'upstream' | 'downstream' | 'path'; target?: string }
export function diagramRole(scene: DiagramScene, item: DiagramNode): Role {
  return item.shape ?? (scene.kind === 'flow' || scene.kind === 'swimlane' ? 'process' : 'service')
}
export function traceDiagram(scene: DiagramScene, origin: string, trace: Trace, only?: Role) {
  const visible = new Set(
    scene.nodes.filter((n) => !only || diagramRole(scene, n.item) === only).map((n) => n.item.id)
  )
  const edges = scene.links
    .map((l) => l.edge)
    .filter((e) => visible.has(e.from) && visible.has(e.to))
  const seen = new Set([origin])
  const queue = [origin]
  const parent = new Map<string, DiagramEdge>()
  const reverse = trace.mode === 'upstream'
  for (const id of queue) {
    for (const edge of edges) {
      if ((reverse ? edge.to : edge.from) !== id) continue
      const next = reverse ? edge.from : edge.to
      if (seen.has(next)) continue
      seen.add(next)
      parent.set(next, edge)
      queue.push(next)
    }
  }
  if (trace.mode !== 'path') {
    return { ids: seen, edges: new Set(edges.filter((e) => seen.has(e.from) && seen.has(e.to))) }
  }
  const path = new Set<DiagramEdge>(),
    ids = new Set([origin])
  let at = trace.target
  while (at && parent.has(at)) {
    const edge = parent.get(at)!
    ids.add(at)
    path.add(edge)
    at = edge.from
  }
  return { ids, edges: path }
}
