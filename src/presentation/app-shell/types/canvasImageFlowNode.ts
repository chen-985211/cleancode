import type { Node } from '@xyflow/react'
import type {
  CanvasImage,
  ImageEdit,
  ImagePoint
} from '../../../contexts/canvas-image/application/CanvasImages'
import type { CanvasObjectIdentity } from '../../../shared-kernel/domain/value-objects/CanvasObjectIdentity'
import type { WorkbenchObjectMotionNodeData } from './workbenchObjectMotion'

interface CanvasImageNodeData extends Record<string, unknown>, WorkbenchObjectMotionNodeData {
  readonly identity: CanvasObjectIdentity
  readonly image: CanvasImage
  readonly read: () => Promise<string>
  readonly edit: (revision: number, edit: ImageEdit) => Promise<void>
  readonly move: (position: ImagePoint) => Promise<void>
  readonly remove: () => Promise<void>
}

export type CanvasImageFlowNode = Node<CanvasImageNodeData, 'image'>
