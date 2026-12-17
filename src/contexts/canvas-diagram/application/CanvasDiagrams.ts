import { layoutDiagram } from './diagramLayout'
import {
  reviseDiagram,
  validateDiagram,
  type Diagram,
  type DiagramContent,
  type DiagramPoint,
  type DiagramRevision
} from '../domain/Diagram'
import type {
  DiagramRegion,
  DiagramRepository,
  DiagramScope,
  DiagramTarget,
  DiagramRestore
} from './ports/DiagramRepository'
export type {
  Diagram,
  DiagramContent,
  DiagramEdge,
  DiagramKind,
  DiagramPoint,
  DiagramNode,
  DiagramRevision,
  DiagramSource
} from '../domain/Diagram'
export {
  diagramErrorCodes,
  diagramKinds,
  edgeVariants,
  timeBases,
  diagramRelations,
  cardinalities,
  fieldKeys,
  diagramStates,
  diagramShapes,
  diagramIdPattern,
  elementIdPattern,
  isDiagramId,
  isDiagramPoint
} from '../domain/Diagram'
export type {
  DiagramRegion,
  DiagramScope,
  DiagramTarget,
  DiagramRestore
} from './ports/DiagramRepository'

export interface DiagramChange extends DiagramScope {
  readonly createdId?: string
}
export interface DiagramApi {
  restore(scope: DiagramScope): Promise<DiagramRestore>
  move(input: DiagramTarget & { position: DiagramPoint }): Promise<Diagram>
  remove(input: DiagramTarget): Promise<void>
  onChanged(listener: (change: DiagramChange) => void): () => void
}

function footprint(content: DiagramContent) {
  // A drill-down keeps the diagram's anchor. Allow room for every view at that position.
  const views = new Set(content.nodes.map((node) => node.parentId))
  const sizes = Array.from(views, (id) => layoutDiagram(content, id).size)
  return {
    width: Math.max(...sizes.map((s) => s.width)),
    height: Math.max(...sizes.map((s) => s.height))
  }
}

export function diagramRegion(diagram: Diagram): DiagramRegion {
  return { position: diagram.position, size: footprint(diagram) }
}

function place(
  content: DiagramContent,
  occupied: readonly DiagramRegion[],
  existing: readonly Diagram[]
) {
  const diagramSize = footprint(content)
  const gap = 44
  const anchor = occupied[0]
  const y = anchor?.position.y ?? 0
  let x = anchor ? anchor.position.x + anchor.size.width + gap : 0
  const obstacles = [...occupied, ...existing.map(diagramRegion)]
  for (const { position, size } of obstacles.sort((a, b) => a.position.x - b.position.x)) {
    if (
      position.y < y + diagramSize.height + gap &&
      position.y + size.height + gap > y &&
      position.x < x + diagramSize.width + gap
    )
      x = Math.max(x, position.x + size.width + gap)
  }
  return { x, y }
}

export class CanvasDiagrams {
  constructor(
    private readonly repository: DiagramRepository,
    private readonly changed: (event: DiagramChange) => void
  ) {}
  restore(scope: DiagramScope) {
    return this.repository.restore(scope)
  }
  read(target: DiagramTarget) {
    return this.repository.read(target)
  }
  async create(
    scope: DiagramScope,
    agentId: string,
    content: DiagramContent,
    occupied: readonly DiagramRegion[],
    permission?: AbortSignal
  ) {
    const diagram = await this.repository.create(
      scope,
      (id, existing) => {
        const diagram = validateDiagram({
          ...content,
          id,
          agentId,
          position: { x: 0, y: 0 },
          revision: 1
        })
        return { ...diagram, position: place(diagram, occupied, existing) }
      },
      permission
    )
    this.changed({
      projectId: scope.projectId,
      workspaceId: scope.workspaceId,
      createdId: diagram.id
    })
    return diagram
  }
  async update(scope: DiagramScope, change: DiagramRevision, permission?: AbortSignal) {
    const next = await this.repository.update(
      { projectId: scope.projectId, workspaceId: scope.workspaceId, id: change.id },
      (d) => reviseDiagram(d, change),
      permission
    )
    this.changed({ projectId: scope.projectId, workspaceId: scope.workspaceId })
    return next
  }
  async move(target: DiagramTarget & { position: DiagramPoint }) {
    const result = await this.repository.update(target, (d) =>
      validateDiagram({ ...d, position: target.position })
    )
    this.changed({ projectId: target.projectId, workspaceId: target.workspaceId })
    return result
  }
  async remove(target: DiagramTarget) {
    await this.repository.remove(target)
    this.changed({ projectId: target.projectId, workspaceId: target.workspaceId })
  }
}
