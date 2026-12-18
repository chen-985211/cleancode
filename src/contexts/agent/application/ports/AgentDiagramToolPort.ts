import type {
  Diagram,
  DiagramContent,
  DiagramRevision,
  DiagramRegion,
  DiagramScope,
  DiagramTarget,
  DiagramRestore
} from '../../../canvas-diagram/application/CanvasDiagrams'
export interface AgentDiagramInputs {
  inspect_diagram: { readonly id?: string }
  create_diagram: Omit<DiagramContent, 'edges'> &
    Partial<Pick<DiagramContent, 'edges'>> & { readonly question?: string }
  update_diagram: DiagramRevision
}
export type AgentDiagramOutput =
  | {
      readonly type: 'diagram'
      readonly diagram: Diagram
      readonly layoutIssues: readonly string[]
    }
  | {
      readonly type: 'diagrams'
      readonly items: readonly Pick<Diagram, 'id' | 'revision' | 'title'>[]
      readonly unreadableCount: number
    }
export interface AgentDiagramToolPort {
  restore(scope: DiagramScope): Promise<DiagramRestore>
  read(target: DiagramTarget): Promise<Diagram>
  create(
    scope: DiagramScope,
    agentId: string,
    content: DiagramContent,
    occupied: readonly DiagramRegion[],
    permission?: AbortSignal
  ): Promise<Diagram>
  update(scope: DiagramScope, change: DiagramRevision, permission?: AbortSignal): Promise<Diagram>
}
