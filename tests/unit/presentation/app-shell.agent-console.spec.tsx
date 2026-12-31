import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'

import { useState } from 'react'
import type { WorkbenchSnapshot } from '../../../src/presentation/app-shell/types/workbenchSnapshot'
import { useWorkspaceAgentActions } from '../../../src/presentation/app-shell/coordinators/useWorkspaceAgentActions'
import { createWorkbenchNodeCreationCoordinator } from '../../../src/presentation/app-shell/workbench/creation/workbenchNodeCreationCoordinator'
import { createWorkbenchNodeLayoutCommitQueue } from '../../../src/presentation/app-shell/workbench/nodes/workbenchNodeLayoutCommitQueue'
import { createDeferred } from '../../fixtures/deferred'
import { AppShell } from '../../../src/presentation/app-shell/shell/AppShell'
import {
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'

describe('app shell Agent console', () => {
  it('renders Codex as a dedicated canvas node instead of a terminal block', async () => {
    const baseWorkbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project')
    const workbench = {
      ...baseWorkbench,
      agents: [
        createAgent('agent-1', '实现 Agent', baseWorkbench.project.id),
        createAgent('agent-2', '审查 Agent', baseWorkbench.project.id, 680)
      ]
    }
    const inspectCodexCli = vi.fn(async () => ({
      status: 'installed' as const,
      version: 'codex-cli 0.144.6'
    }))

    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        inspectCodexCli,
        listWorkbenches: vi.fn(async () => [workbench])
      })
    })

    render(<AppShell />)

    const canvas = screen.getByLabelText('积木画布')
    await waitFor(() =>
      expect(canvas.querySelectorAll('[data-agent-console-node]')).toHaveLength(2)
    )
    const agentConsole = canvas.querySelector('[data-agent-console-node="agent-1"]')

    expect(agentConsole).toHaveAttribute('aria-label', '实现 Agent 控制台')
    expect(agentConsole).toHaveClass('nowheel')
    expect(within(canvas).getByText('实现 Agent')).toBeInTheDocument()
    expect(within(canvas).getByText('审查 Agent')).toBeInTheDocument()
    expect(agentConsole?.querySelector('.agent-console__icon')).not.toBeInTheDocument()
    expect(agentConsole?.querySelector('.agent-console__heading span')).not.toBeInTheDocument()
    expect(
      within(canvas).queryByRole('complementary', { name: 'Agent 面板' })
    ).not.toBeInTheDocument()
    expect(agentConsole).not.toHaveAttribute('data-terminal-block-id')
    expect(inspectCodexCli).toHaveBeenCalledTimes(1)
  })

  it('starts removing on click and restores a rejected removal without losing its neighbor', async () => {
    const workbench = createWorkbenchSnapshot('/tmp/app', 'app')
    const first = createAgent('agent-1', '实现 Agent', workbench.project.id)
    const second = createAgent('agent-2', '审查 Agent', workbench.project.id, 680)
    const request = createDeferred<boolean>()
    const removeWorkspaceAgent = vi.fn(async () => {
      await request.promise
      throw new Error('remove failed')
    })
    const notify = vi.fn()
    const api = createRuntimeApi({
      listWorkbenches: vi.fn(async () => [{ ...workbench, agents: [first, second] }])
    })
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: { ...api, removeWorkspaceAgent }
    })
    render(<AppShell notifications={{ notify, dismiss: vi.fn(), update: vi.fn() }} />)
    const target = await screen.findByLabelText('实现 Agent 控制台')
    const neighbor = screen.getByLabelText('审查 Agent 控制台')
    fireEvent.click(within(target).getByRole('button', { name: '实现 Agent 更多操作' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: '移除' }))
    await waitFor(() => expect(target).toHaveClass('workbench-object-motion--delete'))
    expect(target).toHaveAttribute('inert')
    expect(neighbor).not.toHaveAttribute('inert')
    expect(removeWorkspaceAgent).toHaveBeenCalledOnce()
    await act(async () => request.resolve(true))
    await waitFor(() => expect(target).not.toHaveAttribute('inert'))
    expect(target).toBe(screen.getByLabelText('实现 Agent 控制台'))
    expect(neighbor).toBe(screen.getByLabelText('审查 Agent 控制台'))
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'error',
        title: '无法移除“实现 Agent”',
        message: '请稍后重试。'
      })
    )
  })

  it('deduplicates removal and never overwrites newer Agents, names or selection with a late response', async () => {
    const base = createWorkbenchSnapshot('/tmp/app', 'app')
    const first = createAgent('a', 'Agent 1', base.project.id)
    const second = createAgent('b', 'Agent 2', base.project.id)
    const added = createAgent('c', 'Agent 3', base.project.id)
    const workbench = { ...base, agents: [first, second] }
    const requested = createDeferred<(typeof first)[]>()
    const removeWorkspaceAgent = vi.fn(() => requested.promise)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: { removeWorkspaceAgent }
    })
    const { result } = renderRemovalActions(workbench)
    let removal!: Promise<void>
    act(() => {
      removal = result.current.remove(first)
      void result.current.remove(first)
    })
    expect(removeWorkspaceAgent).toHaveBeenCalledOnce()
    const fresh = { ...second, name: 'Renamed' }
    const updated = { ...workbench, agents: [first, fresh, added] }
    act(() => {
      result.current.setCurrentWorkbench(updated)
      result.current.setWorkbenches([updated])
      result.current.setSelectedAgentId('c')
    })
    await act(async () => {
      requested.resolve([second])
      await removal
    })
    expect(result.current.currentWorkbench?.agents).toEqual([fresh, added])
    expect(result.current.workbenches[0]?.agents).toEqual([fresh, added])
    expect(result.current.selected).toBe('c')
  })

  it('settles overlapping removals out of order without changing a newly selected project', async () => {
    const base = createWorkbenchSnapshot('/tmp/one', 'one')
    const first = createAgent('a', 'Agent 1', base.project.id)
    const second = createAgent('b', 'Agent 2', base.project.id)
    const original = { ...base, agents: [first, second] }
    const other = createWorkbenchSnapshot('/tmp/two', 'two')
    const destination = { ...other, agents: [{ ...first, projectId: other.project.id }] }
    const firstRequest = createDeferred<(typeof first)[]>()
    const secondRequest = createDeferred<(typeof first)[]>()
    const remove = vi
      .fn()
      .mockReturnValueOnce(firstRequest.promise)
      .mockReturnValueOnce(secondRequest.promise)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: { removeWorkspaceAgent: remove }
    })
    const { result } = renderRemovalActions(original)
    act(() => {
      void result.current.remove(first)
      void result.current.remove(second)
    })
    expect(result.current.pendingAgentRemovals.map((item) => item.agentId)).toEqual(['a', 'b'])
    expect(result.current.selected).toBeNull()
    act(() => {
      result.current.setWorkbenches([original, destination])
      result.current.setCurrentWorkbench(destination)
      result.current.setSelectedAgentId('a')
    })
    await act(async () => secondRequest.resolve([first]))
    expect(result.current.pendingAgentRemovals.map((item) => item.agentId)).toEqual(['a'])
    expect(result.current.workbenches[0]?.agents).toEqual([first])
    await act(async () => firstRequest.resolve([second]))
    expect(result.current.pendingAgentRemovals).toEqual([])
    expect(result.current.workbenches[0]?.agents).toEqual([])
    expect(result.current.workbenches[1]).toBe(destination)
    expect(result.current.currentWorkbench).toBe(destination)
    expect(result.current.selected).toBe('a')
    await act(async () => result.current.remove(first))
    expect(remove).toHaveBeenCalledTimes(2)
  })

  it('renames an Agent by double-clicking its title', async () => {
    const baseWorkbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project')
    const first = createAgent('agent-1', 'Agent 1', baseWorkbench.project.id)
    const renamed = { ...first, name: '实现 Agent' }
    const renameWorkspaceAgent = vi.fn(async () => renamed)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        listWorkbenches: vi.fn(async () => [{ ...baseWorkbench, agents: [first] }]),
        renameWorkspaceAgent
      })
    })

    render(<AppShell />)

    const agentConsole = await waitFor(() => {
      const node = document.querySelector('[data-agent-console-node="agent-1"]')
      expect(node).toBeInTheDocument()
      return node as HTMLElement
    })
    fireEvent.doubleClick(
      agentConsole.querySelector('[aria-label="Agent 1，双击重命名"]') as HTMLElement
    )
    const input = agentConsole.querySelector('[aria-label="Agent 名称"]') as HTMLInputElement
    expect(input).toHaveFocus()
    fireEvent.change(input, { target: { value: '实现 Agent' } })
    fireEvent.submit(input.closest('form')!)

    await waitFor(() => expect(agentConsole).toHaveTextContent('实现 Agent'))
    expect(renameWorkspaceAgent).toHaveBeenCalledWith({
      agentId: 'agent-1',
      name: '实现 Agent',
      projectId: baseWorkbench.project.id,
      workspaceId: 'main'
    })
  })

  it('creates another Agent with the compact default layout', async () => {
    const baseWorkbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project')
    const first = createAgent('agent-1', 'Agent 1', baseWorkbench.project.id)
    const second = createAgent('agent-2', 'Agent 2', baseWorkbench.project.id, 680)
    const createWorkspaceAgent = vi.fn(async () => second)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        createWorkspaceAgent,
        listWorkbenches: vi.fn(async () => [{ ...baseWorkbench, agents: [first] }])
      })
    })

    render(<AppShell />)
    const createButton = await screen.findByRole('button', { name: '新建 Agent' })
    await waitFor(() => expect(createButton).toBeEnabled())
    fireEvent.click(createButton)
    await waitFor(() =>
      expect(document.querySelectorAll('[data-agent-console-node]')).toHaveLength(2)
    )

    const currentWorkspace = baseWorkbench.project.workspaces[0]!
    expect(createWorkspaceAgent).toHaveBeenCalledWith({
      agentId: expect.any(String),
      gitBranch: currentWorkspace.gitBranch,
      initialPosition: {
        x: expect.any(Number),
        y: expect.any(Number)
      },
      projectDirectory: baseWorkbench.project.directory,
      projectId: baseWorkbench.project.id,
      providerId: 'codex',
      workspaceDirectory: currentWorkspace.directory,
      workspaceId: currentWorkspace.workspaceId
    })
    expect(document.querySelector('[aria-label="移除 Agent 2"]')).not.toBeInTheDocument()
    expect(document.querySelector('[aria-label="Agent 2 更多操作"]')).toBeInTheDocument()
  })

  it('persists the CleanCode MCP switch through the application action hook', async () => {
    const baseWorkbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project')
    const first = createAgent('agent-1', 'Agent 1', baseWorkbench.project.id)
    const updateWorkspaceAgentMcpCapability = vi.fn(async () => ({
      agent: { ...first, cleancodeMcpEnabled: false },
      session: null
    }))
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        listWorkbenches: vi.fn(async () => [{ ...baseWorkbench, agents: [first] }]),
        updateWorkspaceAgentMcpCapability
      })
    })

    render(<AppShell />)
    const agentConsole = await waitFor(() => {
      const node = document.querySelector('[data-agent-console-node="agent-1"]')
      expect(node).toBeInTheDocument()
      return node as HTMLElement
    })
    const toggle = agentConsole.querySelector('[role="switch"]') as HTMLButtonElement
    fireEvent.click(toggle)

    await waitFor(() =>
      expect(updateWorkspaceAgentMcpCapability).toHaveBeenCalledWith({
        agentId: 'agent-1',
        cleancodeMcpEnabled: false,
        projectId: baseWorkbench.project.id,
        workspaceId: 'main'
      })
    )
    await waitFor(() =>
      expect(
        document.querySelector('[data-agent-console-node="agent-1"] [role="switch"]')
      ).toHaveAttribute('aria-checked', 'false')
    )
  })
})

function renderRemovalActions(workbench: WorkbenchSnapshot) {
  return renderHook(() => {
    const [currentWorkbench, setCurrentWorkbench] = useState<WorkbenchSnapshot | null>(workbench)
    const [workbenches, setWorkbenches] = useState<WorkbenchSnapshot[]>([workbench])
    const [selected, setSelectedAgentId] = useState<string | null>(
      workbench.agents?.[0]?.agentId ?? null
    )
    const { removeWorkspaceAgent: remove, pendingAgentRemovals } = useWorkspaceAgentActions({
      currentWorkbench,
      currentWorkspace: currentWorkbench?.project.workspaces[0],
      defaultProviderId: 'codex',
      layoutCommitQueue: createWorkbenchNodeLayoutCommitQueue(),
      nodeCreationCoordinator: createWorkbenchNodeCreationCoordinator(),
      notify: vi.fn(),
      onConfigureAgentProviders: vi.fn(),
      onWorkspaceAgentCreated: vi.fn(),
      reserveWorkbenchNodeCreation: vi.fn(),
      setCurrentWorkbench,
      setSelectedAgentId,
      setWorkbenches
    })
    return {
      remove,
      pendingAgentRemovals,
      currentWorkbench,
      setCurrentWorkbench,
      setWorkbenches,
      selected,
      setSelectedAgentId,
      workbenches
    }
  })
}

function createAgent(agentId: string, name: string, projectId: string, x = 320) {
  return {
    agentId,
    cleancodeMcpEnabled: true,
    layout: { position: { x, y: 140 }, size: { width: 440, height: 520 } },
    name,
    projectId,
    providerId: 'codex',
    workspaceId: 'main'
  }
}
