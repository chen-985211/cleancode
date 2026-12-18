import { AppError } from '../../../shared-kernel/domain/errors/AppError'
export const diagramErrorCodes = [
  'CANVAS_DIAGRAM_INVALID',
  'CANVAS_DIAGRAM_CHANGED',
  'CANVAS_DIAGRAM_MISSING',
  'CANVAS_DIAGRAM_UNREADABLE'
] as const
export class DiagramError extends AppError<(typeof diagramErrorCodes)[number]> {
  readonly context = 'canvas-diagram'
  constructor(code: (typeof diagramErrorCodes)[number], message: string) {
    super({ code, message, isExpected: true })
  }
}
export const diagramShapes = [
  'client',
  'service',
  'database',
  'queue',
  'document',
  'process',
  'decision',
  'start',
  'end',
  'note',
  'text'
] as const
export const diagramKinds = [
  'architecture',
  'flow',
  'sequence',
  'mind-map',
  'state',
  'er',
  'class',
  'swimlane',
  'timeline',
  'waterfall',
  'dependency'
] as const
export type DiagramKind = (typeof diagramKinds)[number]
export const fieldKeys = ['PK', 'FK', 'PK/FK'] as const
export const cardinalities = ['1', '0..1', '0..*', '1..*'] as const
export const diagramRelations = [
  'association',
  'inheritance',
  'realization',
  'aggregation',
  'composition',
  'dependency'
] as const
interface DiagramField {
  readonly name: string
  readonly type?: string
  readonly key?: (typeof fieldKeys)[number]
}
export const diagramStates = ['implemented', 'proposed'] as const
type Status = (typeof diagramStates)[number]
export interface DiagramSource {
  readonly path: string
  readonly symbol?: string
  readonly line?: number
  readonly endLine?: number
  readonly focus?: { readonly line: number; readonly endLine?: number }
}
export const edgeVariants = ['primary', 'async', 'return'] as const
export const timeBases = ['measured', 'illustrative'] as const
interface DiagramTiming {
  readonly startMs: number
  readonly durationMs?: number
  readonly basis: (typeof timeBases)[number]
}
export interface DiagramNode {
  readonly timing?: DiagramTiming
  readonly subtitle?: string
  readonly tag?: string
  readonly id: string
  readonly label: string
  readonly fields?: readonly DiagramField[]
  readonly methods?: readonly string[]
  readonly shape?: (typeof diagramShapes)[number]
  readonly note?: string
  readonly group?: string
  readonly parentId?: string
  readonly status?: Status
  readonly source?: DiagramSource
}
export interface DiagramEdge {
  readonly variant?: (typeof edgeVariants)[number]
  readonly relation?: (typeof diagramRelations)[number]
  readonly fromCardinality?: (typeof cardinalities)[number]
  readonly toCardinality?: (typeof cardinalities)[number]
  readonly from: string
  readonly to: string
  readonly label?: string
  readonly status?: Status
}
export interface DiagramContent {
  readonly title: string
  readonly kind?: DiagramKind
  readonly nodes: readonly DiagramNode[]
  readonly edges: readonly DiagramEdge[]
}
export interface DiagramPoint {
  readonly x: number
  readonly y: number
}
export interface Diagram extends DiagramContent {
  readonly id: string
  readonly agentId: string
  readonly revision: number
  readonly position: DiagramPoint
}
export interface DiagramRevision extends Partial<DiagramContent> {
  readonly id: string
  readonly revision: number
  readonly removeNodeIds?: readonly string[]
}

export const diagramIdPattern = '^diagram-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
export const elementIdPattern = '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,63}$'
export function isDiagramId(id: unknown): id is string {
  return typeof id === 'string' && new RegExp(diagramIdPattern).test(id)
}
function identifier(value: unknown): value is string {
  return typeof value === 'string' && new RegExp(elementIdPattern).test(value)
}
function record(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).every((k) => keys.includes(k))
  )
}
function text(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    value.length <= max &&
    ![...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
}
export function isDiagramPoint(p: unknown): p is DiagramPoint {
  return record(p, ['x', 'y']) && Number.isFinite(p.x) && Number.isFinite(p.y)
}
function positive(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0
}
function validSourceLines({ line, endLine = line, focus }: Record<string, unknown>) {
  if (line === undefined) return endLine === undefined && focus === undefined
  if (!positive(line) || !positive(endLine) || line > endLine) return false
  if (focus === undefined) return true
  if (!record(focus, ['line', 'endLine'])) return false
  const { line: first, endLine: last = first } = focus
  return positive(first) && positive(last) && line <= first && first <= last && last <= endLine
}
function validSource(source: unknown) {
  if (!record(source, ['path', 'symbol', 'line', 'endLine', 'focus'])) return false
  const { path, symbol } = source
  return (
    text(path, 512) &&
    !path.includes('\\') &&
    !path.includes(':') &&
    path
      .split('/')
      .every((part) => part && part !== '.' && part !== '..' && part.toLowerCase() !== '.git') &&
    (symbol === undefined || text(symbol, 128)) &&
    validSourceLines(source)
  )
}
function choice(value: unknown, options: readonly string[]) {
  return value === undefined || (typeof value === 'string' && options.includes(value))
}
function invalid(message: string): never {
  throw new DiagramError('CANVAS_DIAGRAM_INVALID', message)
}

function validTiming(t: unknown) {
  const ms = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER
  return (
    record(t, ['startMs', 'durationMs', 'basis']) &&
    t.basis !== undefined &&
    choice(t.basis, timeBases) &&
    ms(t.startMs) &&
    (t.durationMs === undefined || ms(t.durationMs))
  )
}
function validMembers(node: Record<string, unknown>) {
  const { fields, methods } = node
  return (
    (fields === undefined ||
      (Array.isArray(fields) &&
        fields.length <= 32 &&
        fields.every(
          (field: unknown) =>
            record(field, ['name', 'type', 'key']) &&
            text(field.name, 96) &&
            (field.type === undefined || text(field.type, 96)) &&
            choice(field.key, fieldKeys)
        ))) &&
    (methods === undefined ||
      (Array.isArray(methods) &&
        methods.length <= 32 &&
        methods.every((method) => text(method, 140))))
  )
}

export function validateDiagram(value: unknown): Diagram {
  if (
    !record(value, ['title', 'kind', 'id', 'agentId', 'revision', 'position', 'nodes', 'edges']) ||
    !isDiagramId(value.id) ||
    !text(value.agentId, 512) ||
    !positive(value.revision) ||
    !isDiagramPoint(value.position) ||
    !text(value.title, 140) ||
    !choice(value.kind, diagramKinds)
  )
    invalid('Invalid diagram metadata.')
  const { nodes, edges } = value
  if (
    !Array.isArray(nodes) ||
    !nodes.length ||
    nodes.length > 80 ||
    !Array.isArray(edges) ||
    edges.length > 160
  )
    invalid('Supply 1–80 nodes and at most 160 edges.')
  const parents = new Map<string, string | undefined>()
  for (const item of nodes as unknown[]) {
    if (
      !record(item, [
        'id',
        'label',
        'shape',
        'subtitle',
        'tag',
        'timing',
        'group',
        'parentId',
        'status',
        'note',
        'source',
        'fields',
        'methods'
      ]) ||
      (item.subtitle !== undefined && !text(item.subtitle, 96)) ||
      (item.tag !== undefined && !text(item.tag, 32)) ||
      (item.timing !== undefined && !validTiming(item.timing)) ||
      !validMembers(item) ||
      !identifier(item.id) ||
      parents.has(item.id) ||
      !text(item.label, 96) ||
      !choice(item.shape, diagramShapes) ||
      !choice(item.status, diagramStates) ||
      (item.parentId !== undefined && !identifier(item.parentId)) ||
      (item.group !== undefined && !text(item.group, 48)) ||
      (item.note !== undefined && !text(item.note, 480)) ||
      (item.source !== undefined && !validSource(item.source))
    )
      invalid(
        'Invalid or duplicate node. Use a workspace-relative path, positive line numbers and a focus range within the source lines.'
      )
    parents.set(item.id, item.parentId)
  }
  // Containment is a forest. Ordinary directed relations may form cycles.
  for (const id of parents.keys()) {
    const seen = new Set<string>()
    let current: string | undefined = id
    while (current !== undefined) {
      if (!parents.has(current) || seen.has(current)) invalid('Unknown or cyclic parentId.')
      seen.add(current)
      current = parents.get(current)
    }
  }
  for (const edge of edges as unknown[]) {
    if (
      !record(edge, [
        'from',
        'to',
        'label',
        'status',
        'relation',
        'variant',
        'fromCardinality',
        'toCardinality'
      ]) ||
      !choice(edge.variant, edgeVariants) ||
      !choice(edge.relation, diagramRelations) ||
      !choice(edge.fromCardinality, cardinalities) ||
      !choice(edge.toCardinality, cardinalities) ||
      !identifier(edge.from) ||
      !identifier(edge.to) ||
      !parents.has(edge.from) ||
      !parents.has(edge.to) ||
      parents.get(edge.from) !== parents.get(edge.to) ||
      (edge.label !== undefined && !text(edge.label, 64)) ||
      !choice(edge.status, diagramStates)
    )
      invalid('Edges must reference nodes in the same view.')
  }
  return value as unknown as Diagram
}

export function reviseDiagram(current: Diagram, change: DiagramRevision): Diagram {
  if (current.id !== change.id || current.revision !== change.revision)
    throw new DiagramError(
      'CANVAS_DIAGRAM_CHANGED',
      'Diagram changed. Read the latest revision before editing.'
    )
  const nodes = new Map(current.nodes.map((n) => [n.id, n]))
  const removed = new Set(change.removeNodeIds)
  for (const id of removed) if (!nodes.delete(id)) invalid('Cannot remove an unknown node.')
  const updates = new Set<string>()
  for (const n of change.nodes ?? []) {
    if (removed.has(n.id) || updates.has(n.id)) invalid('Conflicting node updates.')
    updates.add(n.id)
    nodes.set(n.id, n)
  }
  if (
    !removed.size &&
    !updates.size &&
    change.title === undefined &&
    change.kind === undefined &&
    !change.edges
  )
    invalid('Supply at least one diagram change.')
  return validateDiagram({
    ...current,
    revision: current.revision + 1,
    title: change.title ?? current.title,
    ...(change.kind ? { kind: change.kind } : {}),
    nodes: [...nodes.values()],
    edges: change.edges ?? current.edges.filter((e) => !removed.has(e.from) && !removed.has(e.to))
  })
}
