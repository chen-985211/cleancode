import { act, renderHook, waitFor } from '@testing-library/react'
import { AgentActivityStore } from '../../../src/contexts/agent/presentation/view-models/agentActivityStore'
import { AgentActivityStoreContext } from '../../../src/contexts/agent/presentation/view-models/useAgentActivitySnapshots'
import { createDeferred } from '../../fixtures/deferred'
import { AgentSessionBindingStore } from '../../../src/presentation/app-shell/coordinators/agentSessionBindingStore'
import { AgentSessionBindingContext } from '../../../src/presentation/app-shell/coordinators/agentSessionBindingContext'
import {
  createAgentSessionSnapshot,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'
import { useSidebarSessions } from '../../../src/presentation/app-shell/shell/project-sidebar/useSidebarSessions'

const fixture = createWorkbenchSnapshot('/tmp/app', 'app', { gitBranch: 'main' })
const projectId = fixture.project.id
const main = fixture.project.workspaces[0]
const linked = {
  ...main,
  workspaceId: 'side',
  workspaceKind: 'linked-worktree' as const,
  isCurrent: false
}
const entry = {
  agentId: 'shared',
  providerId: 'codex',
  projectId,
  workspaceId: 'side',
  name: 'Inactive'
}
const active = {
  ...fixture,
  project: { ...fixture.project, workspaces: [main, linked] },
  agents: [
    {
      ...entry,
      workspaceId: 'main',
      name: 'Active',
      cleancodeMcpEnabled: false,
      layout: { position: { x: 0, y: 0 }, size: { width: 500, height: 300 } }
    }
  ]
}

describe('sidebar session projection', () => {
  const original = window.cleancode
  afterEach(() => {
    window.cleancode = original
  })

  it('hides only the requested session and ignores stale reads after switching workspaces', async () => {
    const mainAgent = active.agents[0]!
    const inactive = {
      ...active,
      graph: { ...active.graph, workspaceId: 'side' },
      agents: [{ ...mainAgent, ...entry }]
    }
    const stale = createDeferred<(typeof entry)[]>()
    const read = vi
      .fn()
      .mockResolvedValueOnce([entry])
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValue([])
    Object.assign(window, { cleancode: { listAgentNavigation: read } })
    const { result, rerender } = renderHook(
      ({ workbench, pending }) =>
        useSidebarSessions([workbench], workbench, null, undefined, pending ? [mainAgent] : []),
      { initialProps: { workbench: active, pending: false } }
    )
    const names = () => result.current.items.map((item) => item.name)
    await waitFor(() => expect(names()).toEqual(['Active', 'Inactive']))
    rerender({ workbench: active, pending: true })
    expect(names()).toEqual(['Inactive'])
    expect(read).toHaveBeenCalledOnce()
    rerender({ workbench: inactive, pending: true })
    expect(names()).toEqual(['Inactive'])
    rerender({ workbench: inactive, pending: false })
    await act(async () => stale.resolve([mainAgent]))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(names()).toEqual(['Inactive'])
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('matches completed turns to the exact workspace without navigating or querying again', async () => {
    const store = new AgentActivityStore()
    const read = vi.fn().mockResolvedValue([entry])
    const navigate = vi.fn()
    Object.assign(window, { cleancode: { listAgentNavigation: read } })
    const { result, rerender } = renderHook(
      (selected: string | null) => useSidebarSessions([active], active, selected, navigate),
      {
        initialProps: null as string | null,
        wrapper: ({ children }) => (
          <AgentActivityStoreContext.Provider value={store}>
            {children}
          </AgentActivityStoreContext.Provider>
        )
      }
    )
    await waitFor(() => expect(result.current.items).toHaveLength(2))
    rerender('shared')
    expect(result.current.completedKeys).toEqual([])
    const rows = result.current.items
    act(() => {
      store.recordCompletion({
        completedAt: 100,
        completionId: 'finished',
        identity: {
          invocationId: 'invoke',
          providerId: entry.providerId,
          terminal: {
            projectId,
            projectDirectory: '/tmp/app',
            workspaceId: 'side',
            workspaceDirectory: '/tmp/side',
            gitBranch: 'side',
            blockId: 'terminal',
            owner: { kind: 'agent', id: 'shared' },
            generation: 1,
            sessionId: 'session',
            runId: 'run'
          }
        },
        reason: 'reported',
        terminalRevision: 2
      })
    })
    expect(result.current.completedKeys).toEqual([rows[1]!.key])
    expect(result.current.items).toBe(rows)
    expect(read).toHaveBeenCalledOnce()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('prefers the conversation title over a manual label for live and inactive Agents, without changing the canvas', async () => {
    const live = {
      ...active,
      agents: [{ ...active.agents[0]!, name: '手动名称', conversationTitle: '分析耗时' }]
    }
    const read = vi.fn().mockResolvedValue([{ ...entry, conversationTitle: '排查滚动' }])
    Object.assign(window, { cleancode: { listAgentNavigation: read } })
    const { result, rerender } = renderHook(
      (workbench: typeof active) => useSidebarSessions([workbench], workbench, null),
      { initialProps: live as typeof active }
    )
    expect(result.current.items[0]!.name).toBe('分析耗时')
    expect(live.agents[0]!.name).toBe('手动名称')
    await waitFor(() =>
      expect(result.current.items.map((item) => item.name)).toEqual(['分析耗时', '排查滚动'])
    )
    rerender({ ...active, agents: [{ ...active.agents[0]!, name: '手动名称' }] })
    expect(result.current.items[0]!.name).toBe('手动名称')
    expect(read).toHaveBeenCalledOnce()
  })

  it.each(['切换后的新标题', undefined])(
    'keeps the last observed conversation after terminal exit without resurrecting older metadata (%s)',
    (title) => {
      const store = new AgentSessionBindingStore({ forget: vi.fn() })
      const agent = { ...active.agents[0]!, name: '手动名称', conversationTitle: '旧会话' }
      const workbench = { ...fixture, agents: [agent] }
      let pending = false
      const { result, rerender } = renderHook(
        (current: typeof fixture) =>
          useSidebarSessions([current], current, null, undefined, pending ? [agent] : []),
        {
          initialProps: workbench as typeof fixture,
          wrapper: ({ children }) => (
            <AgentSessionBindingContext.Provider value={store}>
              {children}
            </AgentSessionBindingContext.Provider>
          )
        }
      )
      const workspaceKey = result.current.items[0]!.key
      const session = createAgentSessionSnapshot({ projectId, agentId: agent.agentId })
      const identity = {
        blockId: agent.agentId,
        owner: { kind: 'agent' as const, id: agent.agentId },
        workspaceId: session.workspaceId,
        projectId,
        sessionId: 'pty',
        generation: 1,
        runId: 'run'
      }
      const runtime = {
        ...session.runtime,
        binding: { status: 'persisted' as const, title },
        terminal: { ...session.runtime.terminal, viewIdentity: identity }
      }
      act(() =>
        store.remember({ session: { ...session, runtime }, workspaceKey, agentName: agent.name })
      )
      expect(result.current.items[0]!.name).toBe(title ?? agent.name)
      act(() =>
        store.accept({
          sessionId: session.sessionId,
          agentId: agent.agentId,
          runtime: {
            ...runtime,
            revision: 2,
            terminal: { ...runtime.terminal, status: 'exited', viewIdentity: null }
          }
        })
      )
      expect(store.read(workspaceKey, agent)).toBeNull()
      expect(result.current.items[0]!.name).toBe(title ?? agent.name)
      pending = true
      rerender(workbench)
      expect(result.current.items).toHaveLength(0)
      pending = false
      rerender(workbench)
      expect(result.current.items[0]!.name).toBe(title ?? agent.name)
      rerender({ ...fixture, agents: [{ ...agent, conversationTitle: '重新读取的标题' }] })
      expect(result.current.items[0]!.name).toBe('重新读取的标题')
      rerender({ ...fixture, agents: [] })
      expect(store.getTitles().has(workspaceKey)).toBe(false)
      rerender(workbench)
      expect(result.current.items[0]!.name).toBe('旧会话')
    }
  )

  it('reuses unchanged lists across canvas updates and unselected project switches', () => {
    const readName = vi.fn(() => 'First')
    const first = {
      ...fixture,
      agents: [
        {
          ...active.agents[0]!,
          get name() {
            return readName()
          }
        }
      ]
    }
    const other = createWorkbenchSnapshot('/tmp/other', 'other')
    const second = {
      ...other,
      agents: [{ ...active.agents[0]!, projectId: other.project.id, name: 'Second' }]
    }
    const { result, rerender } = renderHook(
      ({ current, selected }: { current: typeof second; selected: string | null }) =>
        useSidebarSessions([first, second], current, selected),
      { initialProps: { current: first, selected: null as string | null } }
    )
    const initial = result.current.items
    expect(initial.map((item) => item.name)).toEqual(['First', 'Second'])
    readName.mockClear()
    rerender({ current: { ...first, graph: { ...first.graph } }, selected: null })
    rerender({ current: { ...second, agents: [{ ...second.agents[0]! }] }, selected: null })
    expect(result.current.items).toBe(initial)
    expect(readName).not.toHaveBeenCalled()

    rerender({ current: second, selected: 'shared' })
    expect(result.current.items.map((item) => item.current)).toEqual([false, true])
    rerender({ current: first, selected: 'shared' })
    expect(result.current.items.map((item) => item.current)).toEqual([true, false])
    expect(readName).not.toHaveBeenCalled()
  })

  it('batches inactive scopes, gives live data precedence, and opens the precise canvas identity', async () => {
    const navigate = vi.fn()
    const listAgentNavigation = vi.fn(async () => [
      entry,
      { ...entry, workspaceId: 'main', name: 'Old' }
    ])
    Object.assign(window, { cleancode: { listAgentNavigation } })
    const { result, rerender } = renderHook(
      (workbench) => useSidebarSessions([workbench], workbench, 'shared', navigate),
      { initialProps: active }
    )
    await waitFor(() => expect(result.current.items).toHaveLength(2))
    expect(listAgentNavigation).toHaveBeenCalledExactlyOnceWith([
      { projectId, workspaceId: 'side' }
    ])
    expect(result.current.items.map(({ name, current }) => [name, current])).toEqual([
      ['Active', true],
      ['Inactive', false]
    ])
    result.current.items[1].open()
    expect(navigate).toHaveBeenCalledWith({
      target: { projectId, workspaceId: 'side', objectKind: 'agent', objectId: 'shared' }
    })
    rerender({ ...active, agents: [] })
    expect(result.current.items.map((item) => item.name)).toEqual(['Inactive'])
    expect(listAgentNavigation).toHaveBeenCalledOnce()
  })

  it('keeps known rows during a workspace switch, then accepts the fresh inactive list', async () => {
    const refresh = createDeferred<(typeof entry)[]>()
    const listAgentNavigation = vi
      .fn()
      .mockResolvedValueOnce([entry])
      .mockReturnValueOnce(refresh.promise)
    Object.assign(window, { cleancode: { listAgentNavigation } })
    const { result, rerender } = renderHook(
      (workbench) => useSidebarSessions([workbench], workbench, 'shared'),
      { initialProps: active }
    )
    await waitFor(() => expect(result.current.items).toHaveLength(2))
    rerender({ ...active, agents: [{ ...active.agents[0]!, name: 'Renamed' }] })
    rerender({
      ...active,
      graph: { ...active.graph, workspaceId: 'side' },
      agents: [{ ...active.agents[0]!, workspaceId: 'side', name: 'Now live' }]
    })
    expect(result.current.loading).toBe(true)
    expect(result.current.items.map((item) => [item.name, item.current])).toEqual([
      ['Renamed', false],
      ['Now live', true]
    ])
    expect(listAgentNavigation).toHaveBeenCalledTimes(2)
    await act(async () => refresh.resolve([]))
    expect(result.current.items.map((item) => item.name)).toEqual(['Now live'])
    expect(result.current.loading).toBe(false)
  })

  it('keeps only still registered names on failure and replaces them on retry', async () => {
    const listAgentNavigation = vi
      .fn()
      .mockResolvedValueOnce([entry])
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ ...entry, name: 'Fresh' }])
    Object.assign(window, { cleancode: { listAgentNavigation } })
    const { result, rerender } = renderHook(
      (workbench) => useSidebarSessions([workbench], workbench, null),
      { initialProps: active }
    )
    await waitFor(() => expect(result.current.items).toHaveLength(2))
    rerender({
      ...active,
      project: {
        ...active.project,
        workspaces: [main, linked, { ...linked, workspaceId: 'other' }]
      }
    })
    await waitFor(() => expect(result.current.failed).toBe(true))
    const names = () => result.current.items.map((item) => item.name)
    expect(names()).toEqual(['Active', 'Inactive'])
    act(() => result.current.retry())
    expect(names()).toEqual(['Active', 'Inactive'])
    await waitFor(() => expect(names()).toEqual(['Active', 'Fresh']))
  })

  it('ignores an obsolete read after archive and retries a failed read without hiding live rows', async () => {
    let finish!: (value: (typeof entry)[]) => void
    const pending = new Promise<(typeof entry)[]>((resolve) => {
      finish = resolve
    })
    const listAgentNavigation = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockReturnValueOnce(pending)
    Object.assign(window, { cleancode: { listAgentNavigation } })
    const { result, rerender } = renderHook(
      (workbench) => useSidebarSessions([workbench], workbench, null, vi.fn()),
      { initialProps: active }
    )
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(result.current.items[0].name).toBe('Active')
    act(() => result.current.retry())
    expect(listAgentNavigation).toHaveBeenCalledTimes(2)
    rerender({ ...active, project: { ...active.project, workspaces: [main] } })
    await act(async () => finish([entry]))
    expect(result.current.items.map((item) => item.name)).toEqual(['Active'])
    expect(result.current.failed).toBe(false)
  })

  it('does not reuse a previous result when an inactive scope is removed and later restored', async () => {
    let finish!: (value: (typeof entry)[]) => void
    const listAgentNavigation = vi
      .fn()
      .mockResolvedValueOnce([entry])
      .mockReturnValueOnce(
        new Promise<(typeof entry)[]>((resolve) => {
          finish = resolve
        })
      )
    Object.assign(window, { cleancode: { listAgentNavigation } })
    const { result, rerender } = renderHook(
      (workbench) => useSidebarSessions([workbench], workbench, null),
      { initialProps: active }
    )
    await waitFor(() => expect(result.current.items).toHaveLength(2))
    rerender({ ...active, project: { ...active.project, workspaces: [main] } })
    rerender(active)
    expect(result.current.loading).toBe(true)
    expect(result.current.items.map((item) => item.name)).toEqual(['Active'])
    await act(async () => finish([{ ...entry, name: 'Updated' }]))
    expect(result.current.items.map((item) => item.name)).toEqual(['Active', 'Updated'])
  })
})
