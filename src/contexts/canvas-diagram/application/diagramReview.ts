import type { DiagramContent, DiagramEdge } from './CanvasDiagrams'

const nodeProperties = [
  'shape',
  'group',
  'parentId',
  'status',
  'source',
  'subtitle',
  'tag',
  'timing',
  'note',
  'methods',
  'fields'
] as const
const edgeProperties = [
  'variant',
  'status',
  'relation',
  'fromCardinality',
  'toCardinality'
] as const
type Property =
  (typeof nodeProperties)[number] | (typeof edgeProperties)[number] | 'messageOrder' | 'nodeOrder'

interface Difference {
  properties?: readonly Property[]
  change: 'added' | 'changed' | 'removed'
  before?: string
  after?: string
  nodeId?: string
  edge?: DiagramEdge
}
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const other = b as Record<string, unknown>
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k, v]) => same(v, other[k]))
  )
}
function edgeName(d: DiagramContent, e: DiagramEdge) {
  const name = (id: string) => d.nodes.find((n) => n.id === id)?.label ?? id
  return [name(e.from) + ' → ' + name(e.to), e.label].filter(Boolean).join(' · ')
}
export function compareDiagrams(before: DiagramContent, after: DiagramContent) {
  const changes: Difference[] = []
  if (before.title !== after.title || before.kind !== after.kind)
    changes.push({
      change: 'changed',
      before: [before.title, before.kind].filter(Boolean).join(' · '),
      after: [after.title, after.kind].filter(Boolean).join(' · ')
    })
  const remaining = new Map(before.nodes.map((n) => [n.id, n]))
  for (const node of after.nodes) {
    const prior = remaining.get(node.id)
    remaining.delete(node.id)
    if (!same(node, prior))
      changes.push({
        change: prior ? 'changed' : 'added',
        nodeId: node.id,
        properties: prior && nodeProperties.filter((key) => !same(node[key], prior[key])),
        before: prior?.label,
        after: node.label
      })
  }
  for (const prior of remaining.values()) changes.push({ change: 'removed', before: prior.label })
  const priorIds = before.nodes.map((n) => n.id)
  const ids = after.nodes.map((n) => n.id)
  if (
    !same(ids, priorIds) &&
    ids.length === priorIds.length &&
    ids.every((id) => priorIds.includes(id))
  )
    changes.push({ change: 'changed', properties: ['nodeOrder'] })
  // Preserve multiplicity for repeated messages. Match unchanged peers before
  // interpreting a label or relation edit as an addition/removal.
  const old = [...before.edges]
  const edited = after.edges.filter((e) => {
    const index = old.findIndex((o) => same(o, e))
    if (index < 0) return true
    old.splice(index, 1)
    return false
  })
  if (
    after.kind === 'sequence' &&
    !edited.length &&
    !old.length &&
    !same(before.edges, after.edges)
  )
    changes.push({ change: 'changed', properties: ['messageOrder'] })
  for (const edge of edited) {
    const index = old.findIndex((o) => o.from === edge.from && o.to === edge.to)
    const prior = index < 0 ? undefined : old.splice(index, 1)[0]!
    changes.push({
      change: prior ? 'changed' : 'added',
      edge,
      properties: prior && edgeProperties.filter((key) => !same(edge[key], prior[key])),
      before: prior && edgeName(before, prior),
      after: edgeName(after, edge)
    })
  }
  for (const edge of old) changes.push({ change: 'removed', before: edgeName(before, edge) })
  return changes
}

export type ReadDiagramSource = (path: string) => Promise<string>
type ParseImports = (path: string, source: string) => Promise<string[]>
const ext = /\.[cm]?[jt]sx?$/i
function resolveImport(from: string, specifier: string, paths: Set<string>) {
  if (!/^\.{1,2}\//.test(specifier)) return
  const pieces = from.split('/').slice(0, -1)
  for (const part of specifier.split('/')) {
    if (part === '..') {
      if (!pieces.length) return
      pieces.pop()
    } else if (part !== '.' && part) pieces.push(part)
  }
  const base = pieces.join('/')
  if (paths.has(base)) return base
  const prefix = base.replace(/\.[cm]?jsx?$/i, '')
  const candidates = [...paths].filter((p) =>
    [prefix, prefix + '/index'].includes(p.replace(ext, ''))
  )
  return candidates.length === 1 ? candidates[0] : undefined
}
export function linkedFiles(content: DiagramContent) {
  return new Set(
    content.nodes.flatMap((n) => (n.source && ext.test(n.source.path) ? [n.source.path] : []))
  )
}
export async function reviewImports(
  content: DiagramContent,
  read: ReadDiagramSource,
  parse: ParseImports,
  signal: AbortSignal
) {
  const paths = linkedFiles(content)
  const sources = new Map(content.nodes.map((n) => [n.id, n.source?.path]))
  const relations: { from: string; to: string; drawn: boolean }[] = []
  const failed: string[] = []
  for (const from of paths) {
    signal.throwIfAborted()
    try {
      const text = await read(from)
      signal.throwIfAborted()
      const imports = await parse(from, text)
      const targets = new Set(imports.map((spec) => resolveImport(from, spec, paths)))
      for (const to of targets) {
        if (!to) continue
        const drawn = content.edges.some(
          (e) => sources.get(e.from) === from && sources.get(e.to) === to
        )
        relations.push({ from, to, drawn })
      }
    } catch {
      signal.throwIfAborted()
      failed.push(from)
    }
  }
  signal.throwIfAborted()
  return { failed, relations }
}
