import { createAgentError } from '../errors/AgentErrors'
import type { AgentBlockGraphSnapshot } from '../dto/AgentBlockGraphProtocol'
import { createUnexpectedAppError } from '../../../../shared-kernel/application/errors/AppError'
import type { AgentAuditRecord } from '../../domain/entities/AgentAuditRecord'
import { requiresAgentToolApproval } from '../../domain/policies/AgentToolApprovalPolicy'
import type { AgentToolName } from '../../domain/value-objects/AgentToolName'
import type {
  AgentToolContext,
  AgentToolInputByName,
  AgentToolOutput,
  AgentToolStructuredContent
} from '../dto/AgentToolProtocol'
import { createAgentToolFailedResult } from '../dto/AgentToolFailure'
import { parseAgentToolInput } from '../dto/AgentToolInputValidation'
import { agentToolAuditInput } from '../dto/AgentToolAuditInput'
import type { AgentToolApprovalTarget } from '../dto/AgentSessionProtocol'
import type { AgentAuditRepository } from '../ports/AgentAuditRepository'
import type { AgentDiagramToolPort, AgentDiagramOutput } from '../ports/AgentDiagramToolPort'
import { chooseDiagramContent } from '../dto/AgentDiagramSelection'
import { diagramLayoutIssues } from '../../../canvas-diagram/application/diagramLayout'
import { diagramRegion, type Diagram } from '../../../canvas-diagram/application/CanvasDiagrams'
import type { AgentTodoToolPort } from '../ports/AgentTodoToolPort'
import type { AgentBlockGraphToolPort } from '../ports/AgentBlockGraphToolPort'
import type { AgentCanvasLayoutRegion } from '../ports/AgentBlockGraphToolPort'
import type { AgentSessionRepository } from '../ports/AgentSessionRepository'
import type { AgentCollaborationTools } from '../services/AgentCollaborationTools'
import type { ExecuteAgentToolCommand } from '../dto/AgentToolInvocation'

export type { ExecuteAgentToolCommand } from '../dto/AgentToolInvocation'

type AwaitingAgentToolApprovalResult = {
  readonly approval: {
    readonly summary: string
    readonly target: AgentToolApprovalTarget
    readonly toolName: AgentToolName
  }
  readonly status: 'awaiting_approval'
  readonly toolCallId: string
}

export type AgentToolExecutionResult = AwaitingAgentToolApprovalResult | AgentToolStructuredContent

type ParsedAgentToolInvocation = {
  [Name in AgentToolName]: {
    readonly input: AgentToolInputByName[Name]
    readonly toolName: Name
  }
}[AgentToolName]

type CompletedGraphToolResult = Extract<
  AgentToolStructuredContent,
  { readonly graph: AgentBlockGraphSnapshot; readonly status: 'completed' }
>

export class ExecuteAgentToolUseCase {
  constructor(
    private readonly blockGraphTools: AgentBlockGraphToolPort,
    private readonly auditRepository: AgentAuditRepository,
    private readonly agentSessionRepository: AgentSessionRepository,
    private readonly collaboration?: AgentCollaborationTools,
    private readonly todos?: AgentTodoToolPort,
    private readonly diagrams?: AgentDiagramToolPort
  ) {}

  async execute(command: ExecuteAgentToolCommand): Promise<AgentToolExecutionResult> {
    const requiresApproval = requiresAgentToolApproval(command.toolName)
    let invocation: ParsedAgentToolInvocation

    try {
      invocation = parseAgentToolInvocation(command)
    } catch (error) {
      return this.fail(command, requiresApproval, error)
    }

    if (requiresApproval && command.approved !== true) {
      let target: AgentToolApprovalTarget
      try {
        target =
          invocation.toolName === 'todo_merge'
            ? {
                kind: 'todo_merge',
                ...(await this.todoTools().previewMerge(command.projectId, invocation.input))
              }
            : createApprovalTarget(invocation)
      } catch (error) {
        return this.fail(command, requiresApproval, error)
      }
      await this.recordAudit(command, requiresApproval, 'awaiting_approval')
      return {
        approval: {
          summary: createApprovalSummary(invocation),
          target,
          toolName: invocation.toolName
        },
        status: 'awaiting_approval',
        toolCallId: command.toolCallId
      }
    }

    await this.recordAudit(command, requiresApproval, 'started')

    let result: Extract<AgentToolStructuredContent, { readonly status: 'completed' }>
    try {
      result = await this.executeApprovedTool(command, invocation)
    } catch (error) {
      return this.fail(command, requiresApproval, error)
    }

    try {
      await this.recordAudit(command, requiresApproval, 'completed')
    } catch {
      // The graph commit is authoritative; an audit projection failure must not invite a retry.
    }
    return result
  }

  async cancel(
    command: ExecuteAgentToolCommand,
    reason: string
  ): Promise<AgentToolExecutionResult> {
    await this.recordAudit(command, requiresAgentToolApproval(command.toolName), 'canceled')
    return {
      output: { reason, type: 'tool_canceled' },
      status: 'canceled',
      toolCallId: command.toolCallId
    }
  }

  private todoTools() {
    if (!this.todos) throw createAgentError('AGENT_TOOL_UNAVAILABLE', 'TODO tools are unavailable.')
    return this.todos
  }

  private async executeApprovedTool(
    command: ExecuteAgentToolCommand,
    invocation: ParsedAgentToolInvocation
  ): Promise<Extract<AgentToolStructuredContent, { readonly status: 'completed' }>> {
    const context: AgentToolContext = {
      projectDirectory: command.projectDirectory,
      workspaceId: command.workspaceId
    }

    const done = (output: Awaited<ReturnType<AgentTodoToolPort['inspect']>> | AgentDiagramOutput) =>
      ({
        status: 'completed',
        graphChanged: false,
        toolCallId: command.toolCallId,
        output
      }) as const
    switch (invocation.toolName) {
      case 'inspect_diagram':
      case 'create_diagram':
      case 'update_diagram': {
        if (!this.diagrams)
          throw createAgentError('AGENT_TOOL_UNAVAILABLE', 'Diagram tools are unavailable.')
        const { projectId, workspaceId, agentId, permission } = command
        const scope = { projectId, workspaceId }
        permission?.throwIfAborted()
        const detail = (diagram: Diagram) =>
          done({ type: 'diagram', diagram, layoutIssues: diagramLayoutIssues(diagram) })
        if (invocation.toolName === 'inspect_diagram') {
          if (invocation.input.id)
            return detail(await this.diagrams.read({ ...scope, id: invocation.input.id }))
          const { diagrams, unreadableIds } = await this.diagrams.restore(scope)
          return done({
            type: 'diagrams',
            items: diagrams.map(({ id, title, revision }) => ({ id, title, revision })),
            unreadableCount: unreadableIds.length
          })
        }
        if (invocation.toolName === 'update_diagram')
          return detail(await this.diagrams.update(scope, invocation.input, permission))
        const [{ canvasRegions }, graph] = await Promise.all([
          this.resolveWorkspaceLayout(command, 'diagram'),
          this.blockGraphTools.inspectGraph(context)
        ])
        const content = chooseDiagramContent(invocation.input)
        const occupied = [...canvasRegions, ...graph.blocks, ...graph.terminalGroups]
        return detail(await this.diagrams.create(scope, agentId, content, occupied, permission))
      }
      case 'todo_inspect':
        return done(
          await this.todoTools().inspect(command.projectId, invocation.input, command.permission)
        )
      case 'todo_create':
        return done(
          await this.todoTools().create(command.projectId, invocation.input, command.permission)
        )
      case 'todo_update':
        return done(
          await this.todoTools().update(command.projectId, invocation.input, command.permission)
        )
      case 'todo_reorder':
        return done(
          await this.todoTools().reorder(command.projectId, invocation.input, command.permission)
        )
      case 'todo_merge':
        return done(
          await this.todoTools().merge(command.projectId, invocation.input, command.permission)
        )
      case 'list_agents':
      case 'list_agent_providers':
      case 'create_agent':
      case 'send_agent_message':
      case 'wait_agent_message':
        if (!this.collaboration)
          throw createAgentError('AGENT_TOOL_UNAVAILABLE', 'Agent collaboration is unavailable.')
        return {
          status: 'completed',
          graphChanged: false,
          output: await this.collaboration.execute({ ...command, input: invocation.input }),
          toolCallId: command.toolCallId
        }
      case 'inspect_graph':
        return completedGraphResult(
          command.toolCallId,
          await this.blockGraphTools.inspectGraph(context),
          { type: 'block_graph' },
          false
        )
      case 'create_block':
        return this.createTerminalBlock(command, context, invocation.input)
      case 'create_terminal':
        return this.createTerminalStructure(
          command,
          context,
          {
            connections: [],
            ...(invocation.input.terminalGroup
              ? {
                  terminalGroup: {
                    memberRefs: ['terminal'],
                    name: invocation.input.terminalGroup.name
                  }
                }
              : {}),
            terminals: [
              {
                ...(invocation.input.description !== undefined
                  ? { description: invocation.input.description }
                  : {}),
                ...(invocation.input.executionConfig
                  ? { executionConfig: invocation.input.executionConfig }
                  : {}),
                launchCommand: invocation.input.launchCommand,
                name: invocation.input.name,
                ref: 'terminal',
                ...(invocation.input.size ? { size: invocation.input.size } : {})
              }
            ]
          },
          'terminal'
        )
      case 'create_terminal_workflow':
        return this.createTerminalStructure(command, context, invocation.input, 'workflow')
      case 'create_terminal_set':
        return this.createTerminalStructure(command, context, invocation.input, 'multiple')
      case 'update_block':
        return completedGraphResult(
          command.toolCallId,
          await this.blockGraphTools.updateTerminalBlock(context, invocation.input),
          { type: 'block_graph' }
        )
      case 'delete_block':
        return completedGraphResult(
          command.toolCallId,
          await this.blockGraphTools.deleteTerminalBlock(context, invocation.input),
          { type: 'block_graph' }
        )
      case 'create_terminal_group':
        return this.createTerminalGroup(command, context, invocation.input)
      case 'move_terminal_workflow_to_group': {
        const result = await this.blockGraphTools.moveTerminalWorkflowToGroup(context, {
          ...invocation.input,
          ...(await this.resolveWorkspaceLayout(command))
        })
        return completedGraphResult(
          command.toolCallId,
          result.graph,
          {
            arrangedBlockIds: result.movedBlockIds,
            arrangedTerminalGroupIds: result.affectedTerminalGroupIds,
            type: 'block_graph'
          },
          result.graphChanged
        )
      }
      case 'update_terminal_group':
        return completedGraphResult(
          command.toolCallId,
          await this.blockGraphTools.updateTerminalGroup(context, invocation.input),
          { type: 'block_graph' }
        )
      case 'delete_terminal_group':
        return completedGraphResult(
          command.toolCallId,
          await this.blockGraphTools.deleteTerminalGroup(context, invocation.input),
          { type: 'block_graph' }
        )
      case 'update_terminal_execution_config':
        return completedGraphResult(
          command.toolCallId,
          await this.blockGraphTools.updateTerminalExecutionConfig(context, invocation.input),
          { type: 'block_graph' }
        )
      case 'connect_terminal_blocks': {
        const result = await this.blockGraphTools.connectTerminalBlocks(context, invocation.input)
        return completedGraphResult(command.toolCallId, result.graph, {
          connectionId: result.connectionId,
          type: 'block_graph'
        })
      }
      case 'disconnect_terminal_blocks':
        return completedGraphResult(
          command.toolCallId,
          await this.blockGraphTools.disconnectTerminalBlocks(context, invocation.input),
          { type: 'block_graph' }
        )
      case 'inspect_terminal_workflow_plan':
        return {
          graphChanged: false,
          output: {
            plan: await this.blockGraphTools.inspectTerminalWorkflowPlan(context, invocation.input),
            type: 'terminal_workflow_plan'
          },
          status: 'completed',
          toolCallId: command.toolCallId
        }
      case 'arrange_terminal_layout': {
        const layout = await this.resolveWorkspaceLayout(command)
        const result = await this.blockGraphTools.arrangeTerminalLayout(context, {
          ...invocation.input,
          ...layout
        })
        return completedGraphResult(
          command.toolCallId,
          result.graph,
          {
            arrangedBlockIds: result.arrangedBlockIds,
            arrangedTerminalGroupIds: result.arrangedTerminalGroupIds,
            type: 'block_graph'
          },
          result.graphChanged
        )
      }
    }
  }

  private async createTerminalBlock(
    command: ExecuteAgentToolCommand,
    context: AgentToolContext,
    input: AgentToolInputByName['create_block']
  ): Promise<CompletedGraphToolResult> {
    const beforeGraph = await this.blockGraphTools.inspectGraph(context)
    const graph = await this.blockGraphTools.createTerminalBlock(
      context,
      input.position
        ? input
        : {
            ...input,
            ...(await this.resolveWorkspaceLayout(command))
          }
    )
    return completedGraphResult(command.toolCallId, graph, {
      createdBlockId: findNewTerminalBlockId(beforeGraph, graph),
      type: 'block_graph'
    })
  }

  private async createTerminalStructure(
    command: ExecuteAgentToolCommand,
    context: AgentToolContext,
    input: AgentToolInputByName['create_terminal_workflow'],
    structureType: 'multiple' | 'terminal' | 'workflow'
  ): Promise<CompletedGraphToolResult> {
    const result = await this.blockGraphTools.createTerminalWorkflow(context, {
      ...input,
      ...(await this.resolveWorkspaceLayout(command))
    })
    return completedGraphResult(command.toolCallId, result.graph, {
      arrangedBlockIds: result.arrangedBlockIds,
      arrangedTerminalGroupIds: result.arrangedTerminalGroupIds,
      createdConnections: result.createdConnections,
      createdTerminalGroupId: result.createdTerminalGroupId,
      createdTerminals: result.createdTerminals,
      plan: result.plan,
      structureType,
      type: 'terminal_workflow_created'
    })
  }

  private async resolveWorkspaceLayout(
    command: ExecuteAgentToolCommand,
    target: 'execution' | 'diagram' = 'execution'
  ): Promise<{
    readonly canvasRegions: readonly AgentCanvasLayoutRegion[]
  }> {
    const agents =
      (await this.agentSessionRepository.findWorkspace(command.projectId, command.workspaceId)) ??
      []
    const activeAgent = agents.find((agent) => agent.id === command.agentId)

    if (!activeAgent) {
      throw createAgentError('AGENT_SESSION_NOT_FOUND', 'The active Agent layout was not found.')
    }

    const ordered =
      target === 'diagram'
        ? [activeAgent, ...agents.filter((agent) => agent !== activeAgent)]
        : agents
    const canvasRegions = ordered.map((agent) => toCanvasLayoutRegion(agent.layout))
    // Diagram creation already reserves existing drawings inside its write transaction.
    if (target === 'execution' && this.diagrams) {
      const { projectId, workspaceId } = command
      const { diagrams } = await this.diagrams.restore({ projectId, workspaceId })
      canvasRegions.push(...diagrams.map(diagramRegion))
    }
    return { canvasRegions }
  }

  private async createTerminalGroup(
    command: ExecuteAgentToolCommand,
    context: AgentToolContext,
    input: AgentToolInputByName['create_terminal_group']
  ): Promise<CompletedGraphToolResult> {
    const beforeGraph = await this.blockGraphTools.inspectGraph(context)
    const graph = await this.blockGraphTools.createTerminalGroup(
      context,
      !input.position && (input.memberBlockIds?.length ?? 0) === 0
        ? { ...input, ...(await this.resolveWorkspaceLayout(command)) }
        : input
    )
    const createdTerminalGroupId = findNewTerminalGroupId(beforeGraph, graph)
    if (!createdTerminalGroupId) {
      throw createUnexpectedAppError('Created terminal group was not returned by the graph.')
    }
    const createdGroup = graph.terminalGroups.find((group) => group.id === createdTerminalGroupId)
    if (!createdGroup) {
      throw createUnexpectedAppError('Created terminal group was not returned by the graph.')
    }

    return completedGraphResult(command.toolCallId, graph, {
      arrangedBlockIds: [...createdGroup.memberBlockIds],
      arrangedTerminalGroupIds: [createdTerminalGroupId],
      createdTerminalGroupId,
      type: 'block_graph'
    })
  }

  private async fail(
    command: ExecuteAgentToolCommand,
    requiresApproval: boolean,
    error: unknown
  ): Promise<AgentToolExecutionResult> {
    await this.recordAudit(command, requiresApproval, 'failed')
    return createAgentToolFailedResult(command.toolCallId, error)
  }

  private async recordAudit(
    command: ExecuteAgentToolCommand,
    requiresApproval: boolean,
    status: AgentAuditRecord['status']
  ): Promise<void> {
    await this.auditRepository.append({
      createdAt: new Date().toISOString(),
      id: command.toolCallId,
      input: agentToolAuditInput(command.toolName, command.input),
      projectDirectory: command.projectDirectory,
      requiresApproval,
      sessionId: command.sessionId,
      status,
      toolName: command.toolName,
      workspaceId: command.workspaceId
    })
  }
}

function parseAgentToolInvocation(command: ExecuteAgentToolCommand): ParsedAgentToolInvocation {
  return {
    input: parseAgentToolInput(command.toolName, command.input),
    toolName: command.toolName
  } as ParsedAgentToolInvocation
}

function createApprovalTarget(invocation: ParsedAgentToolInvocation): AgentToolApprovalTarget {
  if (invocation.toolName === 'delete_block') {
    return { blockId: invocation.input.blockId, kind: 'terminal_block' }
  }
  throw createUnexpectedAppError('Approval target is not defined for this Agent tool.', {
    toolName: invocation.toolName
  })
}

function createApprovalSummary(invocation: ParsedAgentToolInvocation): string {
  if (invocation.toolName === 'delete_block') {
    return `删除终端积木 ${invocation.input.blockId}`
  }
  if (invocation.toolName === 'todo_merge')
    return `Merge ${invocation.input.items.length} TODO rows`
  return invocation.toolName
}

function completedGraphResult(
  toolCallId: string,
  graph: AgentBlockGraphSnapshot,
  output: Extract<AgentToolOutput, { readonly type: 'block_graph' | 'terminal_workflow_created' }>,
  graphChanged = true
): CompletedGraphToolResult {
  return { graph, graphChanged, output, status: 'completed', toolCallId }
}

function findNewTerminalBlockId(
  beforeGraph: AgentBlockGraphSnapshot,
  afterGraph: AgentBlockGraphSnapshot
): string | undefined {
  const previousBlockIds = new Set(beforeGraph.blocks.map((block) => block.id))
  return afterGraph.blocks.find((block) => !previousBlockIds.has(block.id))?.id
}

function findNewTerminalGroupId(
  beforeGraph: AgentBlockGraphSnapshot,
  afterGraph: AgentBlockGraphSnapshot
): string | undefined {
  const previousTerminalGroupIds = new Set(beforeGraph.terminalGroups.map((group) => group.id))
  return afterGraph.terminalGroups.find((group) => !previousTerminalGroupIds.has(group.id))?.id
}

function toCanvasLayoutRegion(layout: AgentCanvasLayoutRegion): AgentCanvasLayoutRegion {
  return {
    position: { ...layout.position },
    size: { ...layout.size }
  }
}
