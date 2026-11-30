import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import type { UpdateWorkspaceAgentMcpCapabilityResult } from '../../../src/contexts/agent/application/use-cases/UpdateWorkspaceAgentMcpCapabilityUseCase'
import { AgentConsole } from '../../../src/presentation/app-shell/workbench/nodes/agent/AgentConsole'
import { NotificationProvider } from '../../../src/presentation/app-shell/app-features/notifications/NotificationProvider'
import type { AgentToolApprovalController } from '../../../src/presentation/app-shell/workbench/nodes/agent/agentToolApprovalTypes'
import {
  createAgentSessionSnapshot,
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'

describe('Agent console CleanCode MCP toggle', () => {
  it('hides the MCP control when the current Provider does not contribute that capability', async () => {
    const workbench = createWorkbenchSnapshot('/repo/app', 'app')
    const currentWorkspace = workbench.project.workspaces[0]!
    const runtime = createRuntimeApi({
      listAgentProviders: vi.fn(async () => [
        {
          capabilities: {
            activityTracking: false,
            cleancodeMcp: false,
            launchInstructions: false,
            resume: false,
            sessionIdentityCapture: false,
            sessionRefCodec: false
          },
          displayName: 'OpenCode',
          id: 'opencode'
        }
      ])
    })
    Object.defineProperty(window, 'cleancode', { configurable: true, value: runtime })

    render(
      <AgentConsole
        agent={{
          ...createAgent(workbench.project.id, currentWorkspace.workspaceId),
          providerId: 'opencode'
        }}
        currentWorkbench={workbench}
        currentWorkspace={currentWorkspace}
        onMcpCapabilityChange={vi.fn()}
        onRemove={vi.fn()}
        onRename={vi.fn()}
      />
    )

    await waitFor(() => expect(runtime.listAgentProviders).toHaveBeenCalled())
    await waitFor(() =>
      expect(screen.queryByRole('switch', { name: 'CleanCode MCP' })).not.toBeInTheDocument()
    )
  })

  it('keeps the switch in the title bar and clears stale deletion approval after restart', async () => {
    const base = createWorkbenchSnapshot('/repo/app', 'app')
    const target = {
      type: 'terminal' as const,
      id: 'terminal-1',
      name: '本地服务',
      description: '',
      launchCommand: 'pnpm dev',
      position: { x: 0, y: 0 },
      size: { width: 420, height: 260 }
    }
    const workbench = { ...base, graph: { ...base.graph, blocks: [target] } }
    const currentWorkspace = workbench.project.workspaces[0]!
    const agent = {
      agentId: 'agent-1',
      cleancodeMcpEnabled: true,
      layout: { position: { x: 540, y: 120 }, size: { width: 720, height: 460 } },
      name: 'Agent 1',
      projectId: workbench.project.id,
      providerId: 'codex',
      workspaceId: currentWorkspace.workspaceId
    }
    const clearForAgent = vi.fn()
    const approvalController: AgentToolApprovalController = {
      approvals: [
        {
          phase: 'awaiting',
          request: {
            agentId: agent.agentId,
            approvalId: 'approval-1',
            projectDirectory: workbench.project.directory,
            sessionId: 'agent-session-1',
            summary: '删除终端积木 terminal-1',
            target: { blockId: target.id, kind: 'terminal_block' },
            toolName: 'delete_block',
            workspaceId: currentWorkspace.workspaceId
          }
        }
      ],
      approve: vi.fn(async () => undefined),
      clearForAgent,
      dismiss: vi.fn(),
      locate: vi.fn(),
      reject: vi.fn(async () => undefined)
    }
    const onMcpCapabilityChange = vi.fn(async () => ({
      agent: { ...agent, cleancodeMcpEnabled: false },
      session: createAgentSessionSnapshot({
        agentId: agent.agentId,
        gitBranch: null,
        projectDirectory: workbench.project.directory,
        projectId: workbench.project.id,
        providerId: 'codex',
        sessionId: 'agent-session-restarted',
        terminalSourceTheme: 'light' as const,
        workspaceDirectory: currentWorkspace.directory,
        workspaceId: currentWorkspace.workspaceId
      })
    }))
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi()
    })

    const { container } = render(
      <AgentConsole
        agent={agent}
        approvalController={approvalController}
        currentWorkbench={workbench}
        currentWorkspace={currentWorkspace}
        onMcpCapabilityChange={onMcpCapabilityChange}
        onRemove={vi.fn(async () => undefined)}
        onRename={vi.fn(async () => undefined)}
      />
    )
    await waitFor(() => expect(window.cleancode?.attachAgentSession).toHaveBeenCalled())
    expect(container.querySelector('.agent-console__header [role="switch"]')).toBeInTheDocument()

    expect(await screen.findByRole('heading', { name: '删除「本地服务」？' })).toBeVisible()

    fireEvent.click(screen.getByRole('switch', { name: 'CleanCode MCP' }))

    await waitFor(() => expect(onMcpCapabilityChange).toHaveBeenCalledWith(agent, false, 'toggle'))
    expect(clearForAgent).toHaveBeenCalledWith(agent.agentId)
  })

  it('does not bind a late MCP restart result to a different workspace', async () => {
    const mainWorkbench = createWorkbenchSnapshot('/repo/app', 'app')
    const featureWorkbench = createWorkbenchSnapshot('/repo/app', 'app', {
      gitBranch: 'feature',
      workspaceDirectory: '/repo/app-worktrees/feature',
      workspaceId: 'feature'
    })
    const mainWorkspace = mainWorkbench.project.workspaces[0]!
    const featureWorkspace = featureWorkbench.project.workspaces[0]!
    const mainAgent = createAgent(mainWorkbench.project.id, 'main')
    const featureAgent = createAgent(featureWorkbench.project.id, 'feature')
    const pendingUpdate = createDeferred<UpdateWorkspaceAgentMcpCapabilityResult>()
    const onMcpCapabilityChange = vi.fn(() => pendingUpdate.promise)
    const writeAgentSession = vi.fn(async () => undefined)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({ writeAgentSession })
    })
    const actions = {
      onRemove: vi.fn(async () => undefined),
      onRename: vi.fn(async () => undefined)
    }
    const { rerender } = render(
      <AgentConsole
        {...actions}
        agent={mainAgent}
        currentWorkbench={mainWorkbench}
        currentWorkspace={mainWorkspace}
        onMcpCapabilityChange={onMcpCapabilityChange}
      />
    )

    await waitFor(() => expect(window.cleancode?.attachAgentSession).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('switch', { name: 'CleanCode MCP' }))
    await waitFor(() => expect(onMcpCapabilityChange).toHaveBeenCalled())
    rerender(
      <AgentConsole
        {...actions}
        agent={featureAgent}
        currentWorkbench={featureWorkbench}
        currentWorkspace={featureWorkspace}
        onMcpCapabilityChange={onMcpCapabilityChange}
      />
    )
    await waitFor(() =>
      expect(window.cleancode?.attachAgentSession).toHaveBeenLastCalledWith(
        expect.objectContaining({ workspaceId: 'feature' })
      )
    )

    await act(async () => {
      pendingUpdate.resolve({
        agent: { ...mainAgent, cleancodeMcpEnabled: false },
        session: createAgentSessionSnapshot({
          agentId: mainAgent.agentId,
          gitBranch: null,
          projectDirectory: '/repo/app',
          projectId: mainWorkbench.project.id,
          providerId: 'codex',
          sessionId: 'agent-main-restarted',
          terminalSourceTheme: 'light',
          workspaceDirectory: '/repo/app',
          workspaceId: 'main'
        })
      })
    })
    fireEvent.change(screen.getByLabelText('Codex CLI 输入'), {
      target: { value: 'feature input' }
    })

    expect(writeAgentSession).toHaveBeenLastCalledWith({
      input: 'feature input',
      sessionId: 'agent-feature'
    })
  })

  it('reports an MCP switch failure through the notification center without inline text', async () => {
    const workbench = createWorkbenchSnapshot('/repo/app', 'app')
    const currentWorkspace = workbench.project.workspaces[0]!
    const agent = createAgent(workbench.project.id, currentWorkspace.workspaceId)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi()
    })

    const { container } = render(
      <NotificationProvider>
        <AgentConsole
          agent={agent}
          currentWorkbench={workbench}
          currentWorkspace={currentWorkspace}
          onMcpCapabilityChange={vi.fn(async () => {
            throw new Error('restart failed')
          })}
          onRemove={vi.fn(async () => undefined)}
          onRename={vi.fn(async () => undefined)}
        />
      </NotificationProvider>
    )

    await waitFor(() => expect(window.cleancode?.attachAgentSession).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('switch', { name: 'CleanCode MCP' }))

    const notification = await screen.findByRole('status')
    expect(notification).toHaveTextContent('未能切换 CleanCode MCP，请重试。')
    expect(notification).toHaveClass('notification-card--uniform')
    expect(container.querySelector('.agent-mcp-capability__error')).toBeNull()
  })

  it('reconnects a degraded MCP through the existing capability reconfiguration path', async () => {
    const workbench = createWorkbenchSnapshot('/repo/app', 'app')
    const currentWorkspace = workbench.project.workspaces[0]!
    const agent = createAgent(workbench.project.id, currentWorkspace.workspaceId)
    const degradedSession = createAgentSessionSnapshot()
    const onMcpCapabilityChange = vi.fn(async () => ({
      agent,
      session: createAgentSessionSnapshot()
    }))
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        attachAgentSession: vi.fn(async () => ({
          ...degradedSession,
          runtime: {
            ...degradedSession.runtime,
            mcp: { status: 'degraded' as const }
          }
        }))
      })
    })

    render(
      <AgentConsole
        agent={agent}
        currentWorkbench={workbench}
        currentWorkspace={currentWorkspace}
        onMcpCapabilityChange={onMcpCapabilityChange}
        onRemove={vi.fn(async () => undefined)}
        onRename={vi.fn(async () => undefined)}
      />
    )

    fireEvent.click(await screen.findByRole('button', { name: '重新连接 CleanCode MCP' }))
    await waitFor(() =>
      expect(onMcpCapabilityChange).toHaveBeenCalledWith(agent, true, 'reconnect')
    )
  })

  it.each([
    [new Error('reconnect failed'), '未能重新连接 CleanCode MCP，请重试。'],
    [
      {
        code: 'AGENT_TOOL_UNAVAILABLE',
        isExpected: true,
        message: 'Unbound',
        details: { reason: 'conversation_unbound' }
      },
      '当前 CLI 已保留。请在对话保存后重试连接。'
    ]
  ])('explains an explicit reconnect failure', async (error, expected) => {
    const workbench = createWorkbenchSnapshot('/repo/app', 'app')
    const currentWorkspace = workbench.project.workspaces[0]!
    const agent = createAgent(workbench.project.id, currentWorkspace.workspaceId)
    const degradedSession = createAgentSessionSnapshot()
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        attachAgentSession: vi.fn(async () => ({
          ...degradedSession,
          runtime: {
            ...degradedSession.runtime,
            mcp: { status: 'degraded' as const }
          }
        }))
      })
    })

    render(
      <NotificationProvider>
        <AgentConsole
          agent={agent}
          currentWorkbench={workbench}
          currentWorkspace={currentWorkspace}
          onMcpCapabilityChange={vi.fn(async () => {
            throw error
          })}
          onRemove={vi.fn(async () => undefined)}
          onRename={vi.fn(async () => undefined)}
        />
      </NotificationProvider>
    )

    fireEvent.click(await screen.findByRole('button', { name: '重新连接 CleanCode MCP' }))
    const notification = await screen.findByRole('status')
    expect(notification).toHaveTextContent(expected as string)
    expect(notification).toHaveClass('notification-card--uniform')
  })
})

function createAgent(projectId: string, workspaceId: string) {
  return {
    agentId: 'agent-1',
    cleancodeMcpEnabled: true,
    layout: { position: { x: 540, y: 120 }, size: { width: 720, height: 460 } },
    name: 'Agent 1',
    projectId,
    providerId: 'codex',
    workspaceId
  }
}

function createDeferred<T>(): { readonly promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve
  })
  return { promise, resolve }
}
