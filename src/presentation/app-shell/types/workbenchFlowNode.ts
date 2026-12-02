import type { AgentConsoleFlowNode } from './agentConsoleFlowNode'
import type { CanvasImageFlowNode } from './canvasImageFlowNode'
import type { TerminalFlowNode } from './terminalFlowNode'
import type { TerminalGroupFlowNode } from './terminalGroupFlowNode'

export type WorkbenchFlowNode =
  AgentConsoleFlowNode | TerminalFlowNode | TerminalGroupFlowNode | CanvasImageFlowNode
export type MinimapFlowNode = Exclude<WorkbenchFlowNode, CanvasImageFlowNode>
