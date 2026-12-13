import { AgentNode } from './agent/AgentNode'
import { DiagramNode } from './diagram/DiagramNode'
import { ImageNode } from './image/ImageNode'
import { AgentApprovalIntentEdge } from './agent/AgentApprovalIntentEdge'
import { TerminalGroupNode } from './terminal-group/TerminalGroupNode'
import { TerminalNode } from './terminal/TerminalNode'
import { TerminalDependencyEdge } from './terminal/TerminalDependencyEdge'
import type { ComponentType } from 'react'
import type { NodeProps } from '@xyflow/react'
import type { WorkbenchFlowNode } from '../../types/workbenchFlowNode'

export const workbenchNodeTypes = {
  diagram: DiagramNode,
  image: ImageNode,
  agentConsole: AgentNode,
  terminal: TerminalNode,
  terminalGroup: TerminalGroupNode
} satisfies { [N in WorkbenchFlowNode as N['type']]: ComponentType<NodeProps<N>> }

export const workbenchEdgeTypes = {
  terminalDependency: TerminalDependencyEdge,
  approvalIntent: AgentApprovalIntentEdge
}
