import type { AgentConsoleFlowNode } from './agentConsoleFlowNode'
import type { CanvasDiagramFlowNode } from './canvasDiagramFlowNode'
import type { CanvasImageFlowNode } from './canvasImageFlowNode'
import type { TerminalFlowNode } from './terminalFlowNode'
import type { TerminalGroupFlowNode } from './terminalGroupFlowNode'

export type WorkbenchFlowNode =
  | AgentConsoleFlowNode
  | TerminalFlowNode
  | TerminalGroupFlowNode
  | CanvasImageFlowNode
  | CanvasDiagramFlowNode
export type MinimapFlowNode = Exclude<
  WorkbenchFlowNode,
  CanvasImageFlowNode | CanvasDiagramFlowNode
>
