import { agentToolCategoryByName } from '../../domain/value-objects/AgentToolCategories'
import type { AgentToolName } from '../../domain/value-objects/AgentToolName'

export const canvasFamilies = {
  canvas_inspect: {
    description:
      'Inspect diagrams (inspect_diagram), nodes, its supported types, action schemas or a workflow plan.',
    actions: ['inspect_diagram', 'inspect_graph', 'inspect_terminal_workflow_plan']
  },
  canvas_create: {
    description:
      'Draw a diagram (create_diagram, choose kind by intent using canvas_inspect describe), or create a terminal, connected workflow, independent units or visual group in one call.',
    actions: [
      'create_diagram',
      'create_block',
      'create_terminal',
      'create_terminal_workflow',
      'create_terminal_set',
      'create_terminal_group'
    ]
  },
  canvas_update: {
    description:
      'Update diagrams (update_diagram), a terminal, its task or service configuration, or a visual group.',
    actions: [
      'update_diagram',
      'update_block',
      'update_terminal_execution_config',
      'update_terminal_group'
    ]
  },
  canvas_connect: {
    description:
      'Connect an upstream terminal to a downstream terminal in the same group or on the root canvas.',
    actions: ['connect_terminal_blocks']
  },
  canvas_act: {
    description:
      'Arrange selected terminals or move a complete workflow into, between or out of groups.',
    actions: ['arrange_terminal_layout', 'move_terminal_workflow_to_group']
  },
  canvas_remove: {
    description:
      'Delete a terminal, dissolve a group while keeping its terminals, or disconnect a dependency. Only terminal deletion requires CleanCode UI approval.',
    actions: ['delete_block', 'delete_terminal_group', 'disconnect_terminal_blocks']
  }
} as const satisfies Record<string, { description: string; actions: readonly AgentToolName[] }>

export type CanvasMcpName = keyof typeof canvasFamilies
export const canvasMcpNames = Object.keys(canvasFamilies) as CanvasMcpName[]
export function isCanvasMcpName(name: string): name is CanvasMcpName {
  return Object.hasOwn(canvasFamilies, name)
}

export function canvasOperations(name: CanvasMcpName): readonly AgentToolName[] {
  return canvasFamilies[name].actions
}

type CollaborationName = {
  [N in AgentToolName]: (typeof agentToolCategoryByName)[N] extends 'collaboration' ? N : never
}[AgentToolName]

export const agentMcpToolCatalog = [
  { id: 'canvas', tools: canvasMcpNames },
  { id: 'todo', tools: ['todo_inspect', 'todo_edit'] },
  {
    id: 'collaboration',
    tools: (Object.keys(agentToolCategoryByName) as AgentToolName[]).filter(
      (name): name is CollaborationName => agentToolCategoryByName[name] === 'collaboration'
    )
  }
] as const
