import { describeTodoEdit, todoEditOperation } from '../../application/dto/AgentTodoMcpCatalog'
import { agentCollaborationInstructions } from '../../application/dto/AgentCollaborationProtocol'
import {
  describeCanvasAction,
  diagramActions,
  describeCanvasTypes,
  inspectCanvasNode
} from '../../application/dto/AgentCanvasMcpCatalog'
import { canvasOperations, isCanvasMcpName } from '../../application/dto/AgentMcpToolCatalog'
import { agentToolCategoryByName } from '../../domain/value-objects/AgentToolCategories'
import { isAgentToolName } from '../../application/dto/AgentToolProtocol'
import {
  agentMcpAccessResource,
  agentMcpDenial,
  createAgentMcpConfiguration,
  readAgentMcpAccessResource,
  type AgentMcpConfiguration
} from '../../application/dto/AgentMcpConfiguration'
import { createAgentToolFailedResult } from '../../application/dto/AgentToolFailure'
import type { AgentMcpToolCallCommand } from '../../application/ports/AgentMcpServerPort'
import type { AgentToolExecutionResult } from '../../application/use-cases/ExecuteAgentToolUseCase'
import type { AgentToolName } from '../../domain/value-objects/AgentToolName'

export interface CleancodeAgentJsonRpcToolBridgeInput {
  readonly executeMcpTool: (command: AgentMcpToolCallCommand) => Promise<AgentToolExecutionResult>
  readonly configuration?: AgentMcpConfiguration
  readonly onInitialized?: () => void
  readonly projectDirectory: string
  readonly sessionId: string
  readonly workspaceId: string
}

interface JsonRpcRequest {
  readonly id?: number | string
  readonly jsonrpc: '2.0'
  readonly method: string
  readonly params?: unknown
}

type JsonRpcResponse =
  | {
      readonly id: number | string | null
      readonly jsonrpc: '2.0'
      readonly result: unknown
    }
  | {
      readonly error: { readonly code: number; readonly message: string }
      readonly id: number | string | null
      readonly jsonrpc: '2.0'
    }

export class CleancodeAgentJsonRpcToolBridge {
  private readonly waitingRequests = new Map<number | string, AbortController>()
  private initializeAccepted = false
  private initializedPublished = false

  configuration: AgentMcpConfiguration

  constructor(private readonly input: CleancodeAgentJsonRpcToolBridgeInput) {
    this.configuration = input.configuration ?? createAgentMcpConfiguration()
  }

  markInitialized(): void {
    if (this.initializedPublished) return
    this.initializedPublished = true
    this.input.onInitialized?.()
  }

  async handle(request: JsonRpcRequest, signal?: AbortSignal): Promise<JsonRpcResponse | null> {
    if (request.method === 'notifications/cancelled') {
      const requestId = isRecord(request.params) ? request.params.requestId : undefined
      if (typeof requestId === 'string' || typeof requestId === 'number') {
        this.waitingRequests.get(requestId)?.abort()
      }
      return null
    }
    if (request.method === 'notifications/initialized') {
      if (this.initializeAccepted) this.markInitialized()
      return null
    }

    if (request.method === 'initialize') {
      this.initializeAccepted = true
      return createResult(request.id, {
        capabilities: { resources: {}, tools: { listChanged: true } },
        instructions: this.configuration.instructions,
        protocolVersion:
          isRecord(request.params) && request.params.protocolVersion === '2025-11-25'
            ? '2025-11-25'
            : '2025-06-18',
        serverInfo: { name: 'cleancode-agent-tools', version: '1.0.0' }
      })
    }

    if (request.method === 'tools/list') {
      return createResult(request.id, this.configuration.catalog)
    }
    if (request.method === 'resources/list')
      return createResult(request.id, { resources: [agentMcpAccessResource] })
    if (request.method === 'resources/templates/list')
      return createResult(request.id, { resourceTemplates: [] })
    if (request.method === 'resources/read')
      return isRecord(request.params) && request.params.uri === agentMcpAccessResource.uri
        ? createResult(request.id, readAgentMcpAccessResource(this.configuration))
        : createError(request.id, -32002, 'Resource not found.')

    if (request.method === 'tools/call') return this.callTool(request, signal)
    return createError(request.id, -32601, `Unknown method: ${request.method}`)
  }

  private async callTool(request: JsonRpcRequest, signal?: AbortSignal): Promise<JsonRpcResponse> {
    const params = readToolCallParams(request.params)
    if (
      !params ||
      (params.name !== 'todo_edit' &&
        !isCanvasMcpName(params.name) &&
        !isAgentToolName(params.name))
    ) {
      return createError(request.id, -32602, 'Invalid tool call.')
    }
    const toolCallId = createAgentToolCallId()
    const family = isCanvasMcpName(params.name) ? params.name : undefined
    const todoEdit = params.name === 'todo_edit'
    const category = todoEdit
      ? 'todo'
      : isAgentToolName(params.name)
        ? agentToolCategoryByName[params.name]
        : 'canvas'
    const denied = agentMcpDenial(this.configuration, category)
    if (denied) {
      const failure = createAgentToolFailedResult(toolCallId, denied)
      return createResult(request.id, {
        content: [{ type: 'text', text: denied.message }],
        isError: true,
        structuredContent: failure
      })
    }
    if (params.name === 'todo_inspect' && params.arguments.action === 'describe') {
      const operation = todoEditOperation(params.arguments.operation)
      if (
        !operation ||
        Object.keys(params.arguments).some((key) => key !== 'action' && key !== 'operation')
      )
        return createError(request.id, -32602, 'Expected a TODO edit operation.')
      return inspectionResult(request.id, describeTodoEdit(operation))
    }
    if (category === 'todo' && !todoEdit && params.name !== 'todo_inspect')
      return createError(request.id, -32602, 'Use todo_edit for TODO changes.')
    const operation = todoEditOperation(params.arguments.action)
    if (todoEdit && !operation) return createError(request.id, -32602, 'Unknown TODO action.')
    const action = todoEdit ? `todo_${operation}` : family ? params.arguments.action : params.name
    const args = todoEdit
      ? params.arguments.input
      : family
        ? (params.arguments.input ?? {})
        : params.arguments
    if (
      !isRecord(args) ||
      typeof action !== 'string' ||
      ((family || todoEdit) &&
        Object.keys(params.arguments).some((key) => key !== 'action' && key !== 'input'))
    ) {
      return createError(request.id, -32602, 'Expected an action and its input object.')
    }
    const inspect = family === 'canvas_inspect'
    if (inspect && (action === 'types' || action === 'describe')) {
      const detail = action === 'types' ? describeCanvasTypes() : describeCanvasAction(args)
      return detail
        ? inspectionResult(request.id, detail)
        : createError(request.id, -32602, 'Unknown canvas type or action.')
    }
    const inspectNode = inspect && action === 'node'
    if (inspectNode && typeof args.id !== 'string')
      return createError(request.id, -32602, 'Expected input.id.')
    const diagramNode =
      inspectNode &&
      (args.type === 'diagram' ||
        (args.type === undefined && String(args.id).startsWith('diagram-')))
    const toolName = diagramNode ? 'inspect_diagram' : inspectNode ? 'inspect_graph' : action
    if (!isAgentToolName(toolName) || (family && !canvasOperations(family).includes(toolName))) {
      return createError(request.id, -32602, 'Unknown action for this tool.')
    }
    let result: AgentToolExecutionResult
    const controller = toolName === 'wait_agent_message' ? new AbortController() : undefined
    const abort = () => controller?.abort()
    if (controller && request.id !== undefined) {
      if (this.waitingRequests.has(request.id))
        return createError(request.id, -32602, 'Request id is already waiting.')
      this.waitingRequests.set(request.id, controller)
    }
    if (signal?.aborted) abort()
    signal?.addEventListener('abort', abort, { once: true })

    try {
      result = await this.input.executeMcpTool({
        ...(controller ? { signal: controller.signal } : {}),
        input: diagramNode ? { id: args.id } : inspectNode ? {} : args,
        sessionId: this.input.sessionId,
        toolCallId,
        toolName
      })
    } catch (error) {
      result = createAgentToolFailedResult(toolCallId, error)
    } finally {
      signal?.removeEventListener('abort', abort)
      if (controller && request.id !== undefined) this.waitingRequests.delete(request.id)
    }

    if (diagramNode && result.status === 'completed' && result.output.type === 'diagram') {
      const node = result.output.diagram
      return inspectionResult(request.id, {
        node: { ...node, type: 'diagram' },
        relations: [],
        actions: diagramActions
      })
    }
    if (inspectNode && result.status === 'completed' && 'graph' in result) {
      const detail = inspectCanvasNode(result.graph, String(args.id), args.type)
      return detail
        ? inspectionResult(request.id, detail)
        : createError(request.id, -32602, 'Canvas node was not found in this workspace.')
    }
    return createResult(request.id, {
      content: [
        {
          text:
            createToolResultText(toolName, result) +
            (toolName === 'list_agents' &&
            args.includeGuidance === true &&
            result.status === 'completed'
              ? '\n' + agentCollaborationInstructions
              : ''),
          type: 'text'
        }
      ],
      isError:
        result.status === 'awaiting_approval' ||
        result.status === 'canceled' ||
        result.status === 'failed',
      structuredContent: result
    })
  }
}

function inspectionResult(id: JsonRpcRequest['id'], detail: object): JsonRpcResponse {
  return createResult(id, {
    content: [{ type: 'text', text: JSON.stringify(detail) }],
    structuredContent: detail
  })
}

function createToolResultText(toolName: AgentToolName, result: AgentToolExecutionResult): string {
  if (result.status === 'awaiting_approval') {
    return `cleancode tool ${toolName} is awaiting UI approval: ${result.approval.summary}`
  }
  if (result.status === 'canceled') {
    return `cleancode tool ${toolName} canceled: ${result.output.reason}`
  }
  if (result.status === 'failed') {
    return `cleancode tool ${toolName} failed [${result.error.code}]: ${result.error.message}`
  }
  if (result.output.type === 'terminal_workflow_plan') {
    return JSON.stringify(result.output.plan)
  }

  if (!('graph' in result)) {
    return `cleancode tool ${toolName} completed: ${JSON.stringify(result.output)}`
  }

  if (toolName === 'inspect_graph') {
    const graph = result.graph
    return JSON.stringify({
      id: graph.id,
      workspaceId: graph.workspaceId,
      viewport: graph.viewport,
      blocks: graph.blocks.map(({ id, type, name, runtime }) => ({ id, type, name, runtime })),
      terminalGroups: graph.terminalGroups.map(({ id, type, name, memberBlockIds }) => ({
        id,
        type,
        name,
        memberBlockIds
      })),
      connections: graph.connections ?? []
    })
  }

  return `cleancode tool ${toolName} completed: ${JSON.stringify({
    graph: {
      blockCount: result.graph.blocks.length,
      terminalGroupCount: result.graph.terminalGroups.length,
      workspaceId: result.graph.workspaceId
    },
    output: result.output,
    toolCallId: result.toolCallId
  })}`
}

function readToolCallParams(value: unknown): {
  readonly arguments: Record<string, unknown>
  readonly name: string
} | null {
  if (!isRecord(value) || typeof value.name !== 'string') return null
  if (value.arguments !== undefined && !isRecord(value.arguments)) return null
  return { arguments: value.arguments ?? {}, name: value.name }
}

function createResult(id: JsonRpcRequest['id'], result: unknown): JsonRpcResponse {
  return { id: id ?? null, jsonrpc: '2.0', result }
}

function createError(id: JsonRpcRequest['id'], code: number, message: string): JsonRpcResponse {
  return { error: { code, message }, id: id ?? null, jsonrpc: '2.0' }
}

function createAgentToolCallId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `agent-tool-${Date.now()}-${Math.random()}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
