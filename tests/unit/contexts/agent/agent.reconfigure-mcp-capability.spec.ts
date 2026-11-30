import type {
  AgentMcpServerPort,
  RegisteredAgentMcpSession
} from '../../../../src/contexts/agent/application/ports/AgentMcpServerPort'
import {
  RecordingAgentProviderRegistry,
  RecordingAgentTerminalRuntime
} from '../../../fixtures/agentTerminalRuntime'
import type { AgentSessionRepository } from '../../../../src/contexts/agent/application/ports/AgentSessionRepository'
import type { AgentRuntimeScopeValidationPort } from '../../../../src/contexts/agent/application/ports/AgentRuntimeScopeValidationPort'
import { AgentSessionService } from '../../../../src/contexts/agent/application/use-cases/AgentSessionService'
import { UpdateAgentProviderPreferencesUseCase } from '../../../../src/contexts/agent/application/use-cases/UpdateAgentProviderPreferencesUseCase'
import type { AgentToolExecutionResult } from '../../../../src/contexts/agent/application/use-cases/ExecuteAgentToolUseCase'
import { AgentSession } from '../../../../src/contexts/agent/domain/aggregates/AgentSession'
import { AgentProviderPreferences } from '../../../../src/contexts/agent/domain/aggregates/AgentProviderPreferences'
import type { AgentProviderPreferencesRepository } from '../../../../src/contexts/agent/application/ports/AgentProviderPreferencesRepository'
import { AgentConversationScope } from '../../../../src/contexts/agent/domain/value-objects/AgentConversationScope'
import { ProviderSessionRef } from '../../../../src/contexts/agent/domain/value-objects/ProviderSessionRef'
import { createDeferred } from '../../../fixtures/deferred'

describe('reconfigure Agent CleanCode MCP capability', () => {
  it.each(['late handshake', 'disabled categories', 'still degraded'])(
    'rechecks a degraded connection before replacing the CLI (%s)',
    async (outcome) => {
      vi.useFakeTimers()
      const terminal = new RecordingProcessPort()
      const server = new RecordingMcpServerPort()
      const register = server.registerSession.bind(server)
      const registration = vi.spyOn(server, 'registerSession')
      const service = createService(
        new MemoryAgentRepository(createAgent(true, true)),
        terminal,
        server
      )
      try {
        const first = await service.attach(attachCommand())
        const original = registration.mock.calls[0]![0]
        await vi.advanceTimersByTimeAsync(30_000)
        expect((await service.attach(attachCommand())).runtime.mcp.status).toBe('degraded')
        const preparing = createDeferred<void>()
        const proceed = createDeferred<void>()
        registration.mockImplementationOnce(async (command) => {
          preparing.resolve()
          await proceed.promise
          return register(command)
        })
        const reconnect = service.reconfigureAgent({
          agentId: 'agent-1',
          projectId: 'project-1',
          workspaceId: 'main',
          cleancodeMcpEnabled: true,
          intent: 'reconnect'
        })
        await preparing.promise
        if (outcome === 'late handshake') original.onInitialized?.()
        if (outcome === 'disabled categories')
          await service.updateMcpCategories({ canvas: false, collaboration: false, todo: false })
        proceed.resolve()
        const recovered = await reconnect
        if (outcome === 'still degraded') {
          expect(terminal.stops).toEqual([first.sessionId])
          expect(terminal.providers.launchCommands[1]?.providerSessionRef).toEqual(
            terminal.providers.launchCommands[0]?.providerSessionRef
          )
          expect(recovered?.runtime.mcp.status).toBe('initializing')
        } else {
          expect(recovered?.sessionId).toBe(first.sessionId)
          expect(recovered?.runtime.mcp.status).toBe(
            outcome === 'late handshake' ? 'ready' : 'disabled'
          )
          expect(terminal.stops).toEqual([])
          expect(server.unregistered).toEqual([server.registered[1]])
        }
      } finally {
        vi.useRealTimers()
        await service.disposeAll()
      }
    }
  )

  it('retries a failed endpoint before replacing the unhealthy launch and resumes its exact conversation', async () => {
    const process = new RecordingProcessPort()
    const server = new RecordingMcpServerPort()
    const register = vi.spyOn(server, 'registerSession')
    register
      .mockRejectedValueOnce(new Error('temporary listener error'))
      .mockRejectedValueOnce(new Error('listener still offline at launch'))
    const service = createService(
      new MemoryAgentRepository(createAgent(true, true)),
      process,
      server
    )
    const owner = {
      agentId: 'agent-1',
      projectId: 'project-1',
      workspaceId: 'main',
      cleancodeMcpEnabled: true
    }
    try {
      const first = await service.attach(attachCommand())
      expect(first.runtime.mcp.status).toBe('failed')
      register.mockRejectedValueOnce(new Error('still unavailable'))
      await expect(
        service.reconfigureAgent({ ...owner, intent: 'reconnect' })
      ).rejects.toMatchObject({ code: 'AGENT_TOOL_UNAVAILABLE' })
      expect((await service.attach(attachCommand())).runtime.mcp.status).toBe('failed')
      expect(process.stops).toEqual([])
      const recovered = await service.reconfigureAgent({ ...owner, intent: 'reconnect' })
      expect(register).toHaveBeenCalledTimes(4)
      expect(recovered?.runtime.mcp.status).toBe('initializing')
      expect(process.providers.launchCommands.at(-1)).toMatchObject({
        cleancodeMcp: { serverUrl: expect.stringContaining(recovered!.sessionId) },
        providerSessionRef: process.providers.launchCommands[0]!.providerSessionRef
      })
      register.mock.calls.at(-1)![0].onInitialized?.()
      expect((await service.attach(attachCommand())).runtime.mcp.status).toBe('ready')
      await service.reconfigureAgent({ ...owner, intent: 'reconnect' })
      expect(register).toHaveBeenCalledTimes(4)
    } finally {
      await service.disposeAll()
    }
  })
  it.each([false, true])(
    'recovers a previously unreachable launch and protects unbound input (has input = %s)',
    async (hasInput) => {
      const process = new RecordingProcessPort()
      const server = new RecordingMcpServerPort()
      vi.spyOn(server, 'registerSession')
        .mockRejectedValueOnce(new Error('offline'))
        .mockRejectedValueOnce(new Error('still offline'))
      const service = createService(new MemoryAgentRepository(createAgent(true)), process, server)
      try {
        const first = await service.attach(attachCommand())
        if (hasInput) service.write({ sessionId: first.sessionId, input: 'unfinished draft' })
        const reconnect = service.reconfigureAgent({
          agentId: 'agent-1',
          projectId: 'project-1',
          workspaceId: 'main',
          cleancodeMcpEnabled: true,
          intent: 'reconnect'
        })
        if (hasInput) {
          await expect(reconnect).rejects.toMatchObject({
            details: { reason: 'conversation_unbound' }
          })
          expect((await service.attach(attachCommand())).sessionId).toBe(first.sessionId)
          expect(process.stops).toEqual([])
          expect(server.unregistered).toEqual(server.registered)
        } else {
          expect((await reconnect)?.runtime.mcp.status).toBe('initializing')
          expect(process.providers.launchCommands.at(-1)?.cleancodeMcp).toBeDefined()
          expect(process.stops).toEqual([first.sessionId])
        }
      } finally {
        await service.disposeAll()
      }
    }
  )
  it('applies category settings without reconnecting and blocks cached actions in the application', async () => {
    let preferences = AgentProviderPreferences.restore({
      version: 1,
      mcpToolCategories: { canvas: false, collaboration: true, todo: false }
    }).toSnapshot()
    const processPort = new RecordingProcessPort()
    const mcp = new RecordingMcpServerPort()
    const settings: AgentProviderPreferencesRepository = {
      load: async () => preferences,
      save: async (snapshot) => {
        preferences = snapshot
      }
    }
    const service = createService(
      new MemoryAgentRepository(createAgent(true, true)),
      processPort,
      mcp,
      undefined,
      settings
    )
    const first = await service.attach(attachCommand())
    expect(processPort.providers.launchCommands[0]?.cleancodeMcp?.toolCategories).toEqual({
      canvas: false,
      collaboration: true,
      todo: false
    })
    await expect(
      service.executeMcpTool({
        sessionId: first.sessionId,
        toolCallId: 'disabled',
        toolName: 'delete_block',
        input: { blockId: 'terminal-1' }
      })
    ).rejects.toMatchObject({ code: 'AGENT_TOOL_UNAVAILABLE' })
    expect(service.listPendingApprovals()).toEqual([])
    const updatePreferences = new UpdateAgentProviderPreferencesUseCase(
      settings,
      processPort.providers,
      (categories) => service.updateMcpCategories(categories)
    )
    await updatePreferences.execute({
      mcpToolCategories: { canvas: true, collaboration: false, todo: false }
    })
    expect(processPort.launches).toHaveLength(1)
    expect(mcp.configurations.at(-1)?.toolCategories).toEqual(preferences.mcpToolCategories)
    expect(mcp.unregistered).toEqual([])
    await expect(
      service.executeMcpTool({
        sessionId: first.sessionId,
        toolName: 'list_agents',
        toolCallId: 'cached',
        input: {}
      })
    ).rejects.toMatchObject({ details: { reason: 'category_disabled', category: 'collaboration' } })
    await service.disposeAll()
  })

  it('retains an empty endpoint when both categories are disabled', async () => {
    const preferences = AgentProviderPreferences.restore({
      version: 1,
      mcpToolCategories: { canvas: false, collaboration: false, todo: false }
    }).toSnapshot()
    const processPort = new RecordingProcessPort()
    const mcp = new RecordingMcpServerPort()
    const service = createService(
      new MemoryAgentRepository(createAgent(true)),
      processPort,
      mcp,
      undefined,
      { load: async () => preferences, save: async () => undefined }
    )
    const session = await service.attach(attachCommand())
    expect(mcp.registered).toEqual([session.sessionId])
    expect(processPort.launches).toHaveLength(1)
    expect(processPort.providers.launchCommands[0]?.cleancodeMcp).toBeDefined()
    expect(session.runtime.mcp.status).toBe('disabled')
    await service.disposeAll()
  })
  it('starts a disabled Agent with an empty live catalog that can later be enabled', async () => {
    const repository = new MemoryAgentRepository(createAgent(false))
    const processPort = new RecordingProcessPort()
    const mcpServer = new RecordingMcpServerPort()
    const service = createService(repository, processPort, mcpServer)

    await service.attach(attachCommand())

    expect(mcpServer.registered).toHaveLength(1)
    expect(mcpServer.configurations[0]?.catalog.tools).toEqual([])
    expect(processPort.providers.launchCommands[0]?.cleancodeMcp?.toolCategories).toEqual({
      canvas: false,
      collaboration: false,
      todo: false
    })
    await service.disposeAll()
    expect(processPort.providers.launchCommands[0]?.cleancodeMcp).toBeDefined()
  })

  it('revokes approvals and keeps the original CLI, endpoint and thread across a toggle', async () => {
    const repository = new MemoryAgentRepository(createAgent(true, true))
    const processPort = new RecordingProcessPort()
    const mcpServer = new RecordingMcpServerPort()
    const service = createService(repository, processPort, mcpServer)
    const first = await service.attach(attachCommand())
    const approval = service.executeMcpTool({
      input: { blockId: 'terminal-1' },
      sessionId: first.sessionId,
      toolCallId: 'approval-1',
      toolName: 'delete_block'
    })
    await vi.waitFor(() => expect(service.listPendingApprovals()).toHaveLength(1))

    const restarted = await service.reconfigureAgent({
      agentId: 'agent-1',
      cleancodeMcpEnabled: false,
      projectId: 'project-1',
      workspaceId: 'main'
    })

    await expect(approval).resolves.toMatchObject({ status: 'canceled' })
    expect(restarted?.sessionId).toBe(first.sessionId)
    expect(processPort.stops).toEqual([])
    expect(processPort.launches).toHaveLength(1)
    expect(mcpServer.unregistered).toEqual([])
    await expect(
      service.executeMcpTool({
        sessionId: first.sessionId,
        toolCallId: 'cached',
        toolName: 'delete_block',
        input: { blockId: 'a' }
      })
    ).rejects.toMatchObject({ details: { reason: 'agent_disabled' } })
    const enabled = await service.reconfigureAgent({
      agentId: 'agent-1',
      projectId: 'project-1',
      workspaceId: 'main',
      cleancodeMcpEnabled: true
    })
    expect(enabled?.sessionId).toBe(first.sessionId)
    expect(processPort.launches).toHaveLength(1)
    expect(service.listPendingApprovals()).toEqual([])
  })

  it('continues observing natural process exit on the original launch after a toggle', async () => {
    const repository = new MemoryAgentRepository(createAgent(true))
    const processPort = new RecordingProcessPort()
    const service = createService(repository, processPort, new RecordingMcpServerPort())
    await service.attach(attachCommand())
    const restarted = await service.reconfigureAgent({
      agentId: 'agent-1',
      cleancodeMcpEnabled: false,
      projectId: 'project-1',
      workspaceId: 'main'
    })

    processPort.launches[0]?.onExit({ exitCode: 0, generation: 1, launchId: 'launch-1' })
    const reattached = await service.attach(attachCommand())

    expect(reattached.sessionId).toBe(restarted?.sessionId)
    expect(processPort.launches).toHaveLength(1)
    expect(reattached.runtime.launch.status).not.toBe('running')
  })

  it('does not restart a suspended old-scope session after checkout commits', async () => {
    const processPort = new RecordingProcessPort()
    const service = createService(
      new MemoryAgentRepository(createAgent(true)),
      processPort,
      new RecordingMcpServerPort()
    )
    const attached = await service.attach(attachCommand())
    const suspension = await service.suspendWorkspaceDirectory('/repo/app')
    suspension.resolve()

    await expect(
      service.reconfigureAgent({
        agentId: 'agent-1',
        cleancodeMcpEnabled: false,
        projectId: 'project-1',
        workspaceId: 'main'
      })
    ).resolves.toBeNull()

    expect(processPort.stops).toEqual([attached.sessionId])
    expect(processPort.launches).toHaveLength(1)
  })

  it('validates the complete runtime scope before restarting an active session', async () => {
    let isValid = true
    const scopeValidation = {
      isValid: vi.fn(async () => isValid)
    } satisfies AgentRuntimeScopeValidationPort
    const processPort = new RecordingProcessPort()
    const service = createService(
      new MemoryAgentRepository(createAgent(true)),
      processPort,
      new RecordingMcpServerPort(),
      scopeValidation
    )
    await service.attach(attachCommand())
    isValid = false

    await expect(
      service.reconfigureAgent({
        agentId: 'agent-1',
        cleancodeMcpEnabled: false,
        projectId: 'project-1',
        workspaceId: 'main'
      })
    ).rejects.toMatchObject({ code: 'AGENT_SESSION_NOT_FOUND' })

    expect(scopeValidation.isValid).toHaveBeenLastCalledWith({
      agentId: 'agent-1',
      projectDirectory: '/repo/app',
      projectId: 'project-1',
      workspaceDirectory: '/repo/app',
      workspaceId: 'main'
    })
    expect(processPort.stops).toEqual([])
    expect(processPort.launches).toHaveLength(1)
  })
})

class RecordingProcessPort extends RecordingAgentTerminalRuntime {
  readonly providers = new RecordingAgentProviderRegistry()
}

class RecordingMcpServerPort implements AgentMcpServerPort {
  readonly configurations: RegisteredAgentMcpSession['configuration'][] = []
  readonly registered: string[] = []
  readonly unregistered: string[] = []

  async registerSession(session: RegisteredAgentMcpSession) {
    this.configurations.push(session.configuration)
    this.registered.push(session.sessionId)
    return {
      bearerToken: `token-${session.sessionId}`,
      updateConfiguration: (
        configuration: NonNullable<RegisteredAgentMcpSession['configuration']>
      ) => this.configurations.push(configuration),
      dispose: () => this.unregistered.push(session.sessionId),
      url: `http://127.0.0.1:43123/mcp/${session.sessionId}`
    }
  }

  dispose(): void {}
}

class MemoryAgentRepository implements AgentSessionRepository {
  constructor(private readonly agent: AgentSession) {}

  async find(scope: AgentConversationScope): Promise<AgentSession | null> {
    return AgentSession.fromSnapshot(this.agent.toSnapshot(), scope)
  }

  async findAgent(): Promise<AgentSession | null> {
    return AgentSession.fromSnapshot(this.agent.toSnapshot())
  }

  async findWorkspace(): Promise<readonly AgentSession[]> {
    return [AgentSession.fromSnapshot(this.agent.toSnapshot())]
  }

  async save(): Promise<void> {}
  async delete(): Promise<void> {}
  async deleteAgent(): Promise<void> {}
  async deleteProject(): Promise<void> {}
}

function createService(
  repository: AgentSessionRepository,
  processPort: RecordingProcessPort,
  mcpServer: AgentMcpServerPort,
  scopeValidation?: AgentRuntimeScopeValidationPort,
  preferences?: AgentProviderPreferencesRepository
): AgentSessionService {
  return new AgentSessionService(
    processPort,
    mcpServer,
    {
      cancel: async (command, reason): Promise<AgentToolExecutionResult> => ({
        output: { reason, type: 'tool_canceled' },
        status: 'canceled',
        toolCallId: command.toolCallId
      }),
      execute: async (): Promise<AgentToolExecutionResult> => ({
        approval: {
          summary: '删除终端积木 terminal-1',
          target: { blockId: 'terminal-1', kind: 'terminal_block' },
          toolName: 'delete_block'
        },
        status: 'awaiting_approval',
        toolCallId: 'approval-1'
      })
    },
    repository,
    processPort.providers,
    'codex',
    scopeValidation,
    undefined,
    preferences
  )
}

function createAgent(enabled: boolean, withThread = false): AgentSession {
  const agent = AgentSession.create({
    agentId: 'agent-1',
    cleancodeMcpEnabled: enabled,
    layout: { position: { x: 540, y: 120 }, size: { width: 720, height: 460 } },
    name: 'Agent 1',
    projectId: 'project-1',
    providerId: 'codex',
    workspaceId: 'main'
  })
  if (withThread) {
    agent.bindProviderSession(
      AgentConversationScope.create({
        agentId: 'agent-1',
        projectId: 'project-1',
        workspaceId: 'main'
      }),
      ProviderSessionRef.create({
        formatVersion: 1,
        kind: 'codex-thread',
        value: '0190d8a1-8b7d-7d75-9f62-7a663ef87e33'
      })
    )
  }
  return agent
}

function attachCommand() {
  return {
    agentId: 'agent-1',
    onGraphUpdated: () => undefined,
    onRuntimeChanged: () => undefined,
    onToolApprovalRequested: () => undefined,
    projectDirectory: '/repo/app',
    projectId: 'project-1',
    terminalSourceTheme: 'light' as const,
    workspaceDirectory: '/repo/app',
    workspaceId: 'main'
  }
}
