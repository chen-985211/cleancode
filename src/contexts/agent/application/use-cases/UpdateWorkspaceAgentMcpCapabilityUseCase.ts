import { createAgentError } from '../errors/AgentErrors'

import type { AgentSessionSnapshot } from '../dto/AgentSessionProtocol'
import type { WorkspaceAgentSnapshot } from '../dto/WorkspaceAgentSnapshot'
import { toWorkspaceAgentSnapshot } from '../dto/WorkspaceAgentSnapshot'
import type { AgentSessionRepository } from '../ports/AgentSessionRepository'
import type { AgentProviderRegistryPort } from '../ports/AgentProviderRegistryPort'
import type { WorkspaceAgentRuntimePort } from '../ports/WorkspaceAgentRuntimePort'

export interface UpdateWorkspaceAgentMcpCapabilityResult {
  readonly agent: WorkspaceAgentSnapshot
  readonly session: AgentSessionSnapshot | null
}

export class UpdateWorkspaceAgentMcpCapabilityUseCase {
  private readonly pending = new Map<string, Promise<unknown>>()

  constructor(
    private readonly repository: AgentSessionRepository,
    private readonly runtime: WorkspaceAgentRuntimePort,
    private readonly providers: AgentProviderRegistryPort
  ) {}

  execute(
    command: Parameters<WorkspaceAgentRuntimePort['reconfigureAgent']>[0]
  ): Promise<UpdateWorkspaceAgentMcpCapabilityResult> {
    const key = JSON.stringify([command.projectId, command.workspaceId, command.agentId])
    const previous = this.pending.get(key) ?? Promise.resolve()
    const update = previous.then(() => this.save(command))
    const tail = update.catch(() => undefined)
    this.pending.set(key, tail)
    void tail.then(() => {
      if (this.pending.get(key) === tail) this.pending.delete(key)
    })
    return update
  }

  private async save(command: Parameters<WorkspaceAgentRuntimePort['reconfigureAgent']>[0]) {
    const agent = await this.repository.findAgent(
      command.projectId,
      command.workspaceId,
      command.agentId
    )
    if (!agent) {
      throw createAgentError('AGENT_SESSION_NOT_FOUND', 'Agent was not found.')
    }

    const provider = this.providers.require(agent.providerId)
    if (command.cleancodeMcpEnabled && !provider.descriptor.capabilities.cleancodeMcp) {
      throw createAgentError(
        'AGENT_TOOL_UNAVAILABLE',
        'CleanCode MCP is unavailable for this Agent Provider.',
        { providerId: agent.providerId }
      )
    }

    if (command.intent === 'reconnect') {
      if (!agent.cleancodeMcpEnabled)
        return { agent: toWorkspaceAgentSnapshot(agent), session: null }
    } else {
      agent.setCleancodeMcpEnabled(command.cleancodeMcpEnabled)
      await this.repository.save(agent)
    }
    const session = await this.runtime.reconfigureAgent(command)

    return { agent: toWorkspaceAgentSnapshot(agent), session }
  }
}
