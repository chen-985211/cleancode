import type { AgentSessionSnapshot } from '../dto/AgentSessionProtocol'

interface WorkspaceAgentRuntimeLease {
  release(): void
}

export interface UpdateWorkspaceAgentMcpCapabilityCommand {
  readonly agentId: string
  readonly cleancodeMcpEnabled: boolean
  readonly intent?: 'toggle' | 'reconnect'
  readonly projectId: string
  readonly workspaceId: string
}

export interface WorkspaceAgentRuntimePort {
  disposeAgent(command: {
    readonly agentId: string
    readonly projectId: string
    readonly workspaceId: string
  }): Promise<WorkspaceAgentRuntimeLease>
  reconfigureAgent(
    command: UpdateWorkspaceAgentMcpCapabilityCommand
  ): Promise<AgentSessionSnapshot | null>
}
