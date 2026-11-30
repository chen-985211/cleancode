import type { AgentMcpConfiguration } from '../dto/AgentMcpConfiguration'
import type { AgentToolName } from '../../domain/value-objects/AgentToolName'
import type { AgentToolExecutionResult } from '../use-cases/ExecuteAgentToolUseCase'

export interface AgentMcpToolCallCommand {
  readonly signal?: AbortSignal
  readonly input: Record<string, unknown>
  readonly sessionId: string
  readonly toolCallId: string
  readonly toolName: AgentToolName
}

export interface RegisteredAgentMcpSession {
  readonly configuration?: AgentMcpConfiguration
  readonly executeTool: (command: AgentMcpToolCallCommand) => Promise<AgentToolExecutionResult>
  readonly onInitialized?: () => void
  readonly projectDirectory: string
  readonly sessionId: string
  readonly workspaceId: string
}

interface AgentMcpEndpoint {
  readonly bearerToken: string
  readonly url: string
}

export interface AgentMcpRegistration extends AgentMcpEndpoint {
  updateConfiguration(configuration: AgentMcpConfiguration): void
  dispose(): void
}

export interface AgentMcpServerPort {
  registerSession(session: RegisteredAgentMcpSession): Promise<AgentMcpRegistration>
  dispose(): void
}
