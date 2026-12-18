import type { DiagramScene } from '../../../contexts/canvas-diagram/application/diagramLayout'
import type { Node } from '@xyflow/react'
import type {
  Diagram,
  DiagramPoint,
  DiagramSource
} from '../../../contexts/canvas-diagram/application/CanvasDiagrams'
import type { CanvasObjectIdentity } from '../../../shared-kernel/domain/value-objects/CanvasObjectIdentity'
import type { WorkbenchObjectMotionNodeData } from './workbenchObjectMotion'

interface CanvasDiagramNodeData extends Record<string, unknown>, WorkbenchObjectMotionNodeData {
  readonly identity: CanvasObjectIdentity
  readonly previous?: Diagram
  readonly readSource?: (path: string) => Promise<string>
  readonly diagram: Diagram
  readonly scene: DiagramScene
  readonly navigate: (parentId?: string) => void
  readonly move: (position: DiagramPoint) => Promise<void>
  readonly remove: () => Promise<void>
  readonly openSource: (source: DiagramSource) => boolean
  readonly revealAgent: (agentId: string) => void
}
export type CanvasDiagramFlowNode = Node<CanvasDiagramNodeData, 'diagram'>
