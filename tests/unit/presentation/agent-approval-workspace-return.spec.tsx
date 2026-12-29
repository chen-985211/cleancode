import { act, renderHook, waitFor } from '@testing-library/react'
import { StrictMode, useLayoutEffect, type PropsWithChildren } from 'react'

import type { AgentToolApprovalRequest } from '../../../src/contexts/agent/application/dto/AgentSessionProtocol'
import { AgentSessionBindingContext } from '../../../src/presentation/app-shell/coordinators/agentSessionBindingContext'
import { AgentSessionBindingStore } from '../../../src/presentation/app-shell/coordinators/agentSessionBindingStore'
import { useAgentSessionAttachment } from '../../../src/presentation/app-shell/coordinators/useAgentSessionAttachment'
import type { AgentTerminalMeasurement } from '../../../src/presentation/app-shell/workbench/nodes/agent/agentConsoleModel'
import { useAgentToolApprovals } from '../../../src/presentation/app-shell/coordinators/useAgentToolApprovals'
import {
  createAgentSessionSnapshot,
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'

afterEach(() => {
  vi.restoreAllMocks()
  Object.defineProperty(window, 'cleancode', { configurable: true, value: undefined })
})

it('keeps a retained Agent ready while the reconnected terminal reports its size', () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Electron')
  const fixture = createFixture()
  const { result } = renderHook(fixture.useWorkspace, {
    initialProps: { workspaceId: 'main' },
    wrapper: fixture.wrapper
  })
  const operation = result.current.attachment.operation
  expect(operation.status).toBe('idle')
  expect(result.current.attachment.session).toBe(fixture.sessions.main)
  fixture.dimensionsRef.current = { workspaceKey: 'main', dimensions: { columns: 121, rows: 36 } }
  act(() => result.current.attachment.onTerminalMeasured())
  expect(result.current.attachment.operation).toBe(operation)
  expect(fixture.api.attachAgentSession).not.toHaveBeenCalled()
})

it('only starts a retained Agent restart once the destination supplies its own dimensions', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Electron')
  const fixture = createFixture()
  const { result } = renderHook(fixture.useWorkspace, {
    initialProps: { workspaceId: 'main' },
    wrapper: fixture.wrapper
  })
  fixture.dimensionsRef.current = { workspaceKey: 'other', dimensions: { columns: 40, rows: 8 } }
  act(() => result.current.attachment.requestRestart('new'))
  expect(fixture.api.attachAgentSession).not.toHaveBeenCalled()
  expect(result.current.attachment.operation.status).toBe('measuring')
  fixture.dimensionsRef.current = { workspaceKey: 'main', dimensions: { columns: 121, rows: 36 } }
  await act(async () => result.current.attachment.onTerminalMeasured())
  expect(fixture.api.attachAgentSession).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ workspaceId: 'main', restartMode: 'new', columns: 121, rows: 36 })
  )
})

it('never projects a pending approval into the first frame of a different workspace', () => {
  const fixture = createFixture()
  const otherFrames: number[] = []
  const { rerender, result } = renderHook(
    (workspaceId: string) => {
      const { approvals } = fixture.useWorkspace({ workspaceId })
      useLayoutEffect(() => {
        if (workspaceId === 'other') otherFrames.push(approvals.approvals.length)
      }, [approvals, workspaceId])
      return approvals.approvals
    },
    { initialProps: 'main', wrapper: fixture.wrapper }
  )
  act(() => fixture.requestApproval())
  expect(result.current).toHaveLength(1)
  rerender('other')
  expect(otherFrames[0]).toBe(0)
  expect(result.current).toHaveLength(0)
})

it.each(['before leaving', 'while hidden'] as const)(
  'restores an approval requested %s on a hot workspace return without attaching the Agent',
  async (requestedAt) => {
    const fixture = createFixture()
    const { result, rerender } = renderHook(fixture.useWorkspace, {
      initialProps: { workspaceId: 'main' },
      wrapper: fixture.wrapper
    })
    if (requestedAt === 'before leaving') {
      act(() => fixture.requestApproval())
      expect(result.current.approvals.approvals).toHaveLength(1)
    }

    rerender({ workspaceId: 'other' })
    expect(result.current.approvals.approvals).toEqual([])
    if (requestedAt === 'while hidden') act(() => fixture.requestApproval())
    expect(result.current.approvals.approvals).toEqual([])

    rerender({ workspaceId: 'main' })

    expect(result.current.attachment.session).toBe(fixture.sessions.main)
    expect(fixture.api.attachAgentSession).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(result.current.approvals.approvals).toEqual([
        { phase: 'awaiting', request: fixture.request }
      ])
    )
    act(() => fixture.requestApproval())
    expect(result.current.approvals.approvals).toHaveLength(1)

    await act(async () => {
      await result.current.approvals.approve(fixture.request)
    })
    expect(fixture.api.approveAgentTool).toHaveBeenCalledExactlyOnceWith({
      approvalId: fixture.request.approvalId
    })
    expect(result.current.approvals.approvals).toEqual([])
    rerender({ workspaceId: 'other' })
    rerender({ workspaceId: 'main' })
    expect(result.current.approvals.approvals).toEqual([])
    expect(fixture.api.attachAgentSession).not.toHaveBeenCalled()
  }
)

it('shows localized feedback when the reviewed TODO changes', async () => {
  const fixture = createFixture()
  fixture.api.approveAgentTool.mockResolvedValueOnce({
    status: 'failed',
    error: { code: 'TODO_CHANGED', message: 'Inspect the list again.', isExpected: true }
  })
  const { result } = renderHook(fixture.useWorkspace, {
    initialProps: { workspaceId: 'main' },
    wrapper: fixture.wrapper
  })
  act(() => fixture.requestApproval())
  await act(() => result.current.approvals.approve(fixture.request))
  expect(result.current.approvals.approvals[0]?.errorMessage).toContain('待办已变更')
})

function createFixture() {
  const listeners = new Set<(request: AgentToolApprovalRequest) => void>()
  const pending = new Map<string, AgentToolApprovalRequest>()
  const workbench = createWorkbenchSnapshot('/repo/app', 'app')
  const dimensionsRef: { current: AgentTerminalMeasurement | null } = { current: null }
  const reactFlowInstanceRef = { current: null }
  const setCurrentGraph = vi.fn()
  const store = new AgentSessionBindingStore({ hasRetained: () => true, forget: vi.fn() })
  const agents = Object.fromEntries(
    ['main', 'other'].map((workspaceId) => [
      workspaceId,
      {
        agentId: `agent-${workspaceId}`,
        cleancodeMcpEnabled: true,
        layout: { position: { x: 0, y: 0 }, size: { height: 360, width: 640 } },
        name: `Agent ${workspaceId}`,
        projectId: workbench.project.id,
        providerId: 'codex',
        workspaceId
      }
    ])
  )
  const sessions = Object.fromEntries(
    Object.values(agents).map((agent) => {
      const initial = createAgentSessionSnapshot()
      const session = createAgentSessionSnapshot({
        agentId: agent.agentId,
        projectId: agent.projectId,
        sessionId: `session-${agent.workspaceId}`,
        runtime: {
          ...initial.runtime,
          terminal: {
            ...initial.runtime.terminal,
            viewIdentity: {
              blockId: agent.agentId,
              generation: 1,
              owner: { id: agent.agentId, kind: 'agent' },
              projectId: agent.projectId,
              runId: `run-${agent.workspaceId}`,
              sessionId: `pty-${agent.workspaceId}`,
              workspaceId: agent.workspaceId
            }
          }
        },
        workspaceId: agent.workspaceId
      })
      store.remember({ agentName: agent.name, session, workspaceKey: agent.workspaceId })
      return [agent.workspaceId, session]
    })
  )
  const request: AgentToolApprovalRequest = {
    agentId: agents.main!.agentId,
    approvalId: 'approval-main',
    projectDirectory: '/repo/app',
    sessionId: sessions.main!.sessionId,
    summary: '删除终端 terminal-1',
    target: { blockId: 'terminal-1', kind: 'terminal_block' },
    toolName: 'delete_block',
    workspaceId: 'main'
  }
  const api = {
    ...createRuntimeApi({
      approveAgentTool: vi.fn(async ({ approvalId }: { approvalId: string }) => {
        pending.delete(approvalId)
        return { graph: workbench.graph, status: 'completed' as const }
      }),
      onAgentToolApprovalRequested: vi.fn((listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      })
    }),
    replayAgentToolApprovals: vi.fn(
      async (scope: { projectDirectory: string; workspaceId: string }) => {
        for (const approval of pending.values()) {
          if (
            approval.projectDirectory === scope.projectDirectory &&
            approval.workspaceId === scope.workspaceId
          ) {
            for (const listener of listeners) listener(approval)
          }
        }
      }
    )
  }
  Object.defineProperty(window, 'cleancode', { configurable: true, value: api })
  return {
    api,
    dimensionsRef,
    request,
    requestApproval: () => {
      pending.set(request.approvalId, request)
      for (const listener of listeners) listener(request)
    },
    sessions,
    useWorkspace: ({ workspaceId }: { workspaceId: string }) => ({
      approvals: useAgentToolApprovals({
        graph: workbench.graph,
        projectDirectory: '/repo/app',
        reactFlowInstanceRef,
        setCurrentGraph,
        workspaceId
      }),
      attachment: useAgentSessionAttachment({
        activeAgent: agents[workspaceId]!,
        currentWorkbench: workbench,
        currentWorkspace: { ...workbench.project.workspaces[0]!, workspaceId },
        currentWorkspaceKey: workspaceId,
        dimensionsRef
      })
    }),
    wrapper: ({ children }: PropsWithChildren) => (
      <StrictMode>
        <AgentSessionBindingContext.Provider value={store}>
          {children}
        </AgentSessionBindingContext.Provider>
      </StrictMode>
    )
  }
}
