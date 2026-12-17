import type { Diagram, DiagramPoint } from '../../domain/Diagram'
export interface DiagramScope {
  readonly projectId: string
  readonly workspaceId: string
}
export interface DiagramTarget extends DiagramScope {
  readonly id: string
}
export interface DiagramRestore {
  readonly previous?: readonly Diagram[]
  readonly diagrams: readonly Diagram[]
  readonly unreadableIds: readonly string[]
}
export interface DiagramRegion {
  readonly position: DiagramPoint
  readonly size: { readonly width: number; readonly height: number }
}
export interface DiagramRepository {
  restore(scope: DiagramScope): Promise<DiagramRestore>
  read(target: DiagramTarget): Promise<Diagram>
  create(
    scope: DiagramScope,
    make: (id: string, existing: readonly Diagram[]) => Diagram,
    permission?: AbortSignal
  ): Promise<Diagram>
  update(
    target: DiagramTarget,
    apply: (previous: Diagram) => Diagram,
    permission?: AbortSignal
  ): Promise<Diagram>
  remove(target: DiagramTarget): Promise<void>
}
