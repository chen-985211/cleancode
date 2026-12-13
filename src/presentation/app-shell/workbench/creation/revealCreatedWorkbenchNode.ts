import type { Edge, ReactFlowInstance } from '@xyflow/react'

import type { WorkbenchFlowNode } from '../../types/workbenchFlowNode'
import type {
  WorkbenchNodePosition,
  WorkbenchNodeSize,
  WorkbenchScreenRect
} from './workbenchNodeCreationPolicy'
import { resolveWorkbenchNodeCreationViewport } from './workbenchNodeCreationPolicy'
import {
  transitionWorkbenchViewport,
  type WorkbenchViewportCommand
} from '../viewport/workbenchViewportMotion'

interface RevealCreatedWorkbenchNodeInput {
  readonly canvasSize: WorkbenchNodeSize
  readonly nodePosition: WorkbenchNodePosition
  readonly nodeSize: WorkbenchNodeSize
  readonly reactFlowInstance: ReactFlowInstance<WorkbenchFlowNode, Edge>
  readonly oversized?: 'center-at-minimum'
  readonly safeViewport: WorkbenchScreenRect
}

export function revealCreatedWorkbenchNode({
  canvasSize,
  nodePosition,
  nodeSize,
  oversized,
  reactFlowInstance,
  safeViewport
}: RevealCreatedWorkbenchNodeInput): Promise<boolean> {
  const command = {
    intent: { type: 'spatial' },
    type: 'set-viewport',
    viewport: resolveWorkbenchNodeCreationViewport({
      canvasSize,
      nodePosition,
      nodeSize,
      oversized,
      safeViewport
    })
  } satisfies WorkbenchViewportCommand
  return transitionWorkbenchViewport(reactFlowInstance, command)
}
