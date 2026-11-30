import { UpdateWorkspaceAgentMcpCapabilityUseCase } from '../../../../src/contexts/agent/application/use-cases/UpdateWorkspaceAgentMcpCapabilityUseCase'
import type { AgentSessionRepository } from '../../../../src/contexts/agent/application/ports/AgentSessionRepository'
import type { WorkspaceAgentRuntimePort } from '../../../../src/contexts/agent/application/ports/WorkspaceAgentRuntimePort'
import { AgentSession } from '../../../../src/contexts/agent/domain/aggregates/AgentSession'
import { createDeferred } from '../../../fixtures/deferred'
import { AgentProviderRegistry } from '../../../../src/contexts/agent/application/services/AgentProviderRegistry'
import type { AgentProviderContribution } from '../../../../src/contexts/agent/application/ports/AgentProviderContribution'

describe('update workspace Agent MCP capability', () => {
  it.each([true, false])(
    'retries only when MCP is still enabled without writing preferences (enabled = %s)',
    async (enabled) => {
      const agent = createAgent({ cleancodeMcpEnabled: enabled })
      const repository = new MemoryAgentRepository(agent)
      const save = vi.spyOn(repository, 'save')
      const runtime = new RecordingWorkspaceAgentRuntime(repository)
      const useCase = new UpdateWorkspaceAgentMcpCapabilityUseCase(
        repository,
        runtime,
        new AgentProviderRegistry([createProviderContribution('codex', true)])
      )
      const command = {
        agentId: agent.id,
        projectId: agent.projectId,
        workspaceId: agent.workspaceId,
        cleancodeMcpEnabled: true,
        intent: 'reconnect' as const
      }
      const result = await useCase.execute(command)
      expect(result.agent.cleancodeMcpEnabled).toBe(enabled)
      expect(runtime.reconfigured).toEqual(enabled ? [command] : [])
      expect(save).not.toHaveBeenCalled()
    }
  )

  it('persists the desired capability before reconfiguring only the target Agent runtime', async () => {
    const agent = createAgent()
    const repository = new MemoryAgentRepository(agent)
    const runtime = new RecordingWorkspaceAgentRuntime(repository)
    const useCase = new UpdateWorkspaceAgentMcpCapabilityUseCase(
      repository,
      runtime,
      new AgentProviderRegistry([createProviderContribution('codex', true)])
    )

    const result = await useCase.execute({
      agentId: agent.id,
      cleancodeMcpEnabled: false,
      projectId: agent.projectId,
      workspaceId: agent.workspaceId
    })

    expect(runtime.reconfigured).toEqual([
      {
        agentId: 'agent-1',
        cleancodeMcpEnabled: false,
        projectId: 'project-1',
        workspaceId: 'main'
      }
    ])
    expect(runtime.persistedValuesAtReconfigure).toEqual([false])
    expect(result.agent.cleancodeMcpEnabled).toBe(false)
    expect(result.session).toBeNull()
  })

  it('does not enable CleanCode MCP for a Provider that does not contribute the capability', async () => {
    const agent = createAgent({ cleancodeMcpEnabled: false, providerId: 'opencode' })
    const repository = new MemoryAgentRepository(agent)
    const save = vi.spyOn(repository, 'save')
    const runtime = new RecordingWorkspaceAgentRuntime(repository)
    const useCase = new UpdateWorkspaceAgentMcpCapabilityUseCase(
      repository,
      runtime,
      new AgentProviderRegistry([createProviderContribution('opencode', false)])
    )

    await expect(
      useCase.execute({
        agentId: agent.id,
        cleancodeMcpEnabled: true,
        projectId: agent.projectId,
        workspaceId: agent.workspaceId
      })
    ).rejects.toMatchObject({ code: 'AGENT_TOOL_UNAVAILABLE' })

    expect(save).not.toHaveBeenCalled()
    expect(runtime.reconfigured).toEqual([])
  })

  it('applies rapid opposite switches in request order even when the first save is slow', async () => {
    const agent = createAgent()
    const repository = new MemoryAgentRepository(agent)
    const runtime = new RecordingWorkspaceAgentRuntime(repository)
    const useCase = new UpdateWorkspaceAgentMcpCapabilityUseCase(
      repository,
      runtime,
      new AgentProviderRegistry([createProviderContribution('codex', true)])
    )
    const firstSave = createDeferred<void>()
    const save = repository.save.bind(repository)
    vi.spyOn(repository, 'save').mockImplementationOnce(async (updated) => {
      await firstSave.promise
      return save(updated)
    })
    const target = { agentId: agent.id, projectId: agent.projectId, workspaceId: agent.workspaceId }
    const off = useCase.execute({ ...target, cleancodeMcpEnabled: false })
    await vi.waitFor(() => expect(repository.save).toHaveBeenCalledOnce())
    const on = useCase.execute({ ...target, cleancodeMcpEnabled: true })
    firstSave.resolve()
    await Promise.all([off, on])
    expect(runtime.persistedValuesAtReconfigure).toEqual([false, true])
    expect((await repository.findAgent())?.cleancodeMcpEnabled).toBe(true)
  })
})

class RecordingWorkspaceAgentRuntime implements WorkspaceAgentRuntimePort {
  readonly persistedValuesAtReconfigure: boolean[] = []
  readonly reconfigured: Parameters<WorkspaceAgentRuntimePort['reconfigureAgent']>[0][] = []

  constructor(private readonly repository: AgentSessionRepository) {}

  async disposeAgent() {
    return { release: () => undefined }
  }

  async reconfigureAgent(
    command: Parameters<WorkspaceAgentRuntimePort['reconfigureAgent']>[0]
  ): Promise<null> {
    this.reconfigured.push(command)
    const persisted = await this.repository.findAgent(
      command.projectId,
      command.workspaceId,
      command.agentId
    )
    this.persistedValuesAtReconfigure.push(persisted?.cleancodeMcpEnabled ?? true)
    return null
  }
}

class MemoryAgentRepository implements AgentSessionRepository {
  constructor(private agent: AgentSession) {}

  async find(): Promise<AgentSession | null> {
    return null
  }

  async findAgent(): Promise<AgentSession | null> {
    return AgentSession.fromSnapshot(this.agent.toSnapshot())
  }

  async findWorkspace(): Promise<readonly AgentSession[]> {
    return [AgentSession.fromSnapshot(this.agent.toSnapshot())]
  }

  async save(agent: AgentSession): Promise<void> {
    this.agent = AgentSession.fromSnapshot(agent.toSnapshot())
  }

  async delete(): Promise<void> {}
  async deleteAgent(): Promise<void> {}
  async deleteProject(): Promise<void> {}
}

function createAgent(
  input: { readonly cleancodeMcpEnabled?: boolean; readonly providerId?: string } = {}
): AgentSession {
  return AgentSession.create({
    agentId: 'agent-1',
    cleancodeMcpEnabled: input.cleancodeMcpEnabled,
    layout: { position: { x: 540, y: 120 }, size: { width: 720, height: 460 } },
    name: 'Agent 1',
    projectId: 'project-1',
    providerId: input.providerId ?? 'codex',
    workspaceId: 'main'
  })
}

function createProviderContribution(id: string, cleancodeMcp: boolean): AgentProviderContribution {
  return {
    ...(cleancodeMcp ? { cleancodeCapability: { inject: () => ({ args: [], env: {} }) } } : {}),
    descriptor: {
      capabilities: {
        activityTracking: false,
        cleancodeMcp,
        launchInstructions: cleancodeMcp,
        resume: false,
        sessionIdentityCapture: false,
        sessionRefCodec: false
      },
      displayName: id,
      icon: {
        paths: [{ d: 'M2 2h20v20H2z' }],
        viewBox: '0 0 24 24'
      },
      id
    },
    detector: {
      inspect: async () => ({ providerId: id, status: 'installed', version: 'test' })
    },
    launcher: {
      createLaunchPlan: async () => ({
        args: [],
        env: {},
        executable: id
      })
    }
  }
}
