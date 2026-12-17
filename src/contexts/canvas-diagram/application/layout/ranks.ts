import type { DiagramEdge, DiagramNode } from '../../domain/Diagram'

// Collapse strongly connected packages before ranking. Cycles in process
// diagrams instead retain their step order and get a separate return path.
export function dependencyComponents(items: DiagramNode[], edges: DiagramEdge[]) {
  const adjacency = new Map(items.map((n) => [n.id, [] as string[]]))
  for (const edge of edges) adjacency.get(edge.from)!.push(edge.to)
  const index = new Map<string, number>(),
    low = new Map<string, number>()
  const stack: string[] = []
  const component = new Map<string, string>()
  const cyclic = new Set<string>()
  function visit(id: string) {
    const current = index.size
    index.set(id, current)
    low.set(id, current)
    stack.push(id)
    for (const to of adjacency.get(id)!) {
      if (!index.has(to)) {
        visit(to)
        low.set(id, Math.min(low.get(id)!, low.get(to)!))
      } else if (!component.has(to)) {
        low.set(id, Math.min(low.get(id)!, index.get(to)!))
      }
      if (id === to) cyclic.add(id)
    }
    if (current !== low.get(id)) return
    let member: string
    do {
      member = stack.pop()!
      component.set(member, id)
      if (member !== id) {
        cyclic.add(id)
        cyclic.add(member)
      }
    } while (member !== id)
  }
  for (const item of items) if (!index.has(item.id)) visit(item.id)
  return { component, cyclic }
}

export function tiers(
  items: DiagramNode[],
  edges: DiagramEdge[],
  components?: Map<string, string>
) {
  const owner = (id: string) => components?.get(id) ?? id
  const entries = new Map(
    items.map((n) => [
      owner(n.id),
      { rank: 0, inputs: new Set<string>(), outputs: new Set<string>() }
    ])
  )
  for (const { from, to } of edges) {
    const a = owner(from),
      b = owner(to)
    if (a === b) continue
    entries.get(a)!.outputs.add(b)
    entries.get(b)!.inputs.add(a)
  }
  const pending = new Map(entries)
  while (pending.size) {
    const [id, node] = [...pending].sort(([, a], [, b]) => a.inputs.size - b.inputs.size)[0]!
    pending.delete(id)
    for (const child of node.outputs) {
      const target = pending.get(child)
      if (!target) continue
      target.inputs.delete(id)
      target.rank = Math.max(target.rank, node.rank + 1)
    }
  }
  const rows: DiagramNode[][] = []
  for (const item of items) {
    const rank = entries.get(owner(item.id))!.rank
    const row = (rows[rank] ??= [])
    row.push(item)
  }
  if (components) {
    const order = [...entries.keys()]
    for (const row of rows)
      row.sort((a, b) => order.indexOf(owner(a.id)) - order.indexOf(owner(b.id)))
  }
  return rows
}
