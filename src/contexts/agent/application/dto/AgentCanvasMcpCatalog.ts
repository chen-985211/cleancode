import { agentToolCategoryByName } from '../../domain/value-objects/AgentToolCategories'
import type { AgentToolName } from '../../domain/value-objects/AgentToolName'
import { agentToolDefinitions } from './AgentToolProtocol'
import { objectSchema } from './AgentToolJsonSchema'
import type { AgentBlockGraphSnapshot } from './AgentBlockGraphProtocol'

import { canvasFamilies, canvasMcpNames, canvasOperations } from './AgentMcpToolCatalog'
import { diagramInstructions } from './AgentDiagramMcpCatalog'
import { canvasAuthoringInstructions } from './AgentMcpInstructions'

const inspectionActions = ['types', 'describe', 'node'] as const
export const canvasMcpDefinitions = canvasMcpNames.map((name) => ({
  name,
  description: canvasFamilies[name].description,
  annotations: {
    readOnlyHint: name === 'canvas_inspect',
    destructiveHint: name === 'canvas_remove',
    openWorldHint: false
  },
  inputSchema: objectSchema(
    {
      action: {
        type: 'string',
        oneOf: [
          ...(name === 'canvas_inspect' ? inspectionActions : []),
          ...canvasOperations(name)
        ].map((value) => ({ const: value }))
      },
      input: {
        type: 'object',
        additionalProperties: true,
        description:
          'Action arguments. Use canvas_inspect action=describe with input.action for its exact parameters. For node use input.id; for a type use input.type.'
      }
    },
    ['action']
  )
}))

interface CanvasNodeType {
  readonly type: string
  readonly description: string
  readonly actions: readonly AgentToolName[]
  inspect(graph: AgentBlockGraphSnapshot, id: string): object | undefined
}

const dependency = {
  type: 'terminal-dependency',
  sourceType: 'terminal',
  targetType: 'terminal',
  meaning: 'The source must complete or become ready before the target starts.',
  actions: ['connect_terminal_blocks', 'disconnect_terminal_blocks']
}
const membership = {
  type: 'group-membership',
  sourceType: 'terminal-group',
  targetType: 'terminal',
  meaning:
    'The group contains the terminal. Membership is closed over complete dependency workflows.',
  actions: ['move_terminal_workflow_to_group']
}
function memberRelation(groupId: string, blockId: string) {
  return { type: membership.type, sourceId: groupId, targetId: blockId }
}
const diagramType = {
  type: 'diagram',
  description: 'An explanatory diagram. Its internal edges never run terminals.'
}
export const diagramActions = ['inspect_diagram', 'update_diagram']
const nodeTypes: readonly CanvasNodeType[] = [
  {
    type: 'terminal',
    description:
      'An executable canvas node with task or service configuration and observable session state.',
    actions: [
      'update_block',
      'update_terminal_execution_config',
      'arrange_terminal_layout',
      'move_terminal_workflow_to_group',
      'connect_terminal_blocks',
      'disconnect_terminal_blocks',
      'inspect_terminal_workflow_plan',
      'delete_block'
    ],
    inspect(graph, id) {
      const node = graph.blocks.find((item) => item.id === id)
      if (!node) return
      const group = graph.terminalGroups.find((item) => item.memberBlockIds.includes(id))
      const edges = (graph.connections ?? []).filter(
        (edge) => edge.sourceBlockId === id || edge.targetBlockId === id
      )
      return {
        node,
        groupId: group?.id ?? null,
        relations: [
          ...edges.map((edge) => ({
            id: edge.id,
            type: dependency.type,
            sourceId: edge.sourceBlockId,
            targetId: edge.targetBlockId
          })),
          ...(group ? [memberRelation(group.id, id)] : [])
        ],
        actions: this.actions.filter(
          (action) => action !== 'disconnect_terminal_blocks' || edges.length > 0
        )
      }
    }
  },
  {
    type: 'terminal-group',
    description:
      'A visual container for independent terminals and complete workflows. It may be empty.',
    actions: [
      'update_terminal_group',
      'arrange_terminal_layout',
      'move_terminal_workflow_to_group',
      'delete_terminal_group'
    ],
    inspect(graph, id) {
      const node = graph.terminalGroups.find((item) => item.id === id)
      if (node)
        return {
          node,
          relations: node.memberBlockIds.map((member) => memberRelation(id, member)),
          actions: this.actions
        }
    }
  }
]
const relationTypes = [dependency, membership]

export function describeCanvasTypes() {
  return {
    types: [...nodeTypes.map(({ type, description }) => ({ type, description })), diagramType],
    relations: relationTypes,
    details:
      'Use describe with input.type or input.action. Use node with input.id and optional input.type.'
  }
}

export function describeCanvasAction(input: Record<string, unknown>) {
  if (typeof input.type === 'string') {
    if (input.type === 'diagram')
      return { ...diagramType, actions: diagramActions, rules: diagramInstructions }
    const relation = relationTypes.find((item) => item.type === input.type)
    if (relation) return relation
    const type = nodeTypes.find((item) => item.type === input.type)
    if (type)
      return {
        type: type.type,
        description: type.description,
        actions: type.actions,
        rules: canvasAuthoringInstructions
      }
    return
  }
  const definition = agentToolDefinitions.find(
    (tool) => tool.name === input.action && agentToolCategoryByName[tool.name] === 'canvas'
  )
  if (!definition) return
  return {
    action: definition.name,
    tool: canvasMcpNames.find((name) => canvasOperations(name).includes(definition.name)),
    description: definition.description,
    inputSchema: definition.inputSchema,
    requiresApproval: definition.requiresApproval
  }
}

export function inspectCanvasNode(graph: AgentBlockGraphSnapshot, id: string, type?: unknown) {
  for (const descriptor of nodeTypes) {
    if (type !== undefined && type !== descriptor.type) continue
    const node = descriptor.inspect(graph, id)
    if (node) return node
  }
}
