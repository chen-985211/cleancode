import { WorkspaceSettingsHarness } from '../../fixtures/presentation/WorkspaceSettingsHarness'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { useWorkspaceInitialization } from '../../../src/presentation/app-shell/coordinators/useWorkspaceInitialization'
import { createWorkbenchNodeStore } from '../../../src/presentation/app-shell/workbench/nodes/workbenchNodeStore'
import { WorkspaceInitialization } from '../../../src/contexts/project/domain/aggregates/WorkspaceInitialization'
import type { WorkspaceInitializationResult } from '../../../src/contexts/project/application/dto/WorkspaceInitializationDetails'
import type { WorkbenchSnapshot } from '../../../src/presentation/app-shell/types/workbenchSnapshot'
import { createWorkbenchSnapshot } from '../../fixtures/presentation/appShellFixtures'

describe('workspace initialization coordination', () => {
  afterEach(() => {
    Object.defineProperty(window, 'cleancode', { configurable: true, value: undefined })
  })

  it('reports incomplete content through the global notification controller without a canvas panel', async () => {
    const f = fixture()
    const notifications = {
      notify: vi.fn(() => 'notice'),
      update: vi.fn(() => true),
      dismiss: vi.fn()
    }
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: { applyWorkspaceInitialization: vi.fn() }
    })
    const failed = {
      ...f.workbench,
      initialization: {
        ...f.details.initialization,
        items: f.details.initialization.items.map((item) => ({
          ...item,
          status: 'failed' as const,
          errorCode: 'AGENT_PROVIDER_UNAVAILABLE' as const
        }))
      }
    }
    const { rerender } = renderController(failed, vi.fn(), notifications)
    await waitFor(() => expect(notifications.notify).toHaveBeenCalledOnce())
    expect(notifications.notify).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'error', action: expect.objectContaining({ icon: 'retry' }) })
    )
    expect(document.querySelector('.workspace-initialization-panel')).toBeNull()
    rerender()
    expect(notifications.notify).toHaveBeenCalledOnce()
  })

  it.each(['branch', 'issue'] as const)(
    'uses the latest project settings when creating from %s',
    async (source) => {
      const f = fixture()
      const committed = vi.fn(async () => ({ ...f.workbench, initialization: null }))
      const create = vi.fn<Parameters<typeof useWorkspaceInitialization>[0]['createWorkspace']>(
        async (_workbench, _branch, options) => {
          if (options?.beforeCreate) await options.beforeCreate()
          return committed()
        }
      )
      let finishSave!: () => void
      const save = vi.fn(
        () =>
          new Promise((resolve) => {
            finishSave = () =>
              resolve({
                defaults: { templates: [], agents: [{ providerId: 'test-agent', count: 1 }] },
                removedTemplateIds: []
              })
          })
      )
      Object.defineProperty(window, 'cleancode', {
        configurable: true,
        value: {
          applyWorkspaceInitialization: vi.fn(),
          getWorkspaceDefaults: vi.fn(async () => ({
            defaults: { templates: [], agents: [] },
            removedTemplateIds: []
          })),
          listBlockTemplates: vi.fn(async () => []),
          discoverCreatableAgentProviders: vi.fn(async () => [
            { descriptor: { id: 'test-agent', displayName: 'Test Agent', icon: null } }
          ]),
          getAgentProviderPreferences: vi.fn(async () => ({ disabledProviderIds: [] })),
          listWorkspaceInitializations: vi.fn(async () => []),
          saveWorkspaceDefaults: save
        }
      })
      const { result } = renderController(f.workbench, create)
      render(result.current.renderSettings([f.workbench], vi.fn()), {
        wrapper: WorkspaceSettingsHarness
      })
      fireEvent.click(await screen.findByRole('button', { name: '添加 Agent' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Test Agent' }))
      await waitFor(() => expect(save).toHaveBeenCalledOnce())
      const issueCommand = {
        projectDirectory: f.workbench.project.directory,
        repository: 'owner/repo',
        number: 42,
        branchName: 'feature',
        baseBranch: 'main'
      }
      let creation!: Promise<boolean>
      await act(async () => {
        creation =
          source === 'issue'
            ? result.current.createIssueWorkspace(f.workbench, issueCommand)
            : result.current.createBranchWorkspace(f.workbench, 'feature')
      })
      if (source === 'issue') expect(committed).not.toHaveBeenCalled()
      else expect(committed).toHaveBeenCalledOnce()
      await act(async () => {
        finishSave()
        expect(await creation).toBe(true)
      })
      expect(create).toHaveBeenCalledWith(f.workbench, 'feature', {
        requestId: expect.any(String),
        issueCommand: source === 'issue' ? issueCommand : undefined,
        ...(source === 'issue' ? { beforeCreate: expect.any(Function) } : {}),
        defaults: { templates: [], agents: [{ providerId: 'test-agent', count: 1 }] }
      })
    }
  )

  it('keeps an empty canvas free of defaults configuration prompts', () => {
    const f = fixture()
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: { applyWorkspaceInitialization: vi.fn() }
    })
    renderController({ ...f.workbench, initialization: null }, vi.fn())
    expect(screen.queryByText('空白画布')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '配置默认内容' })).not.toBeInTheDocument()
  })

  it.each(['refs/remotes/origin/main', undefined])(
    'resumes the saved request from settings with its original base %s',
    async (baseBranch) => {
      const f = fixture()
      const operation = { ...f.details.initialization, baseBranch }
      const create = vi.fn(async () => ({ ...f.workbench, initialization: null }))
      Object.defineProperty(window, 'cleancode', {
        configurable: true,
        value: {
          getWorkspaceDefaults: async () => ({
            defaults: { templates: [], agents: [] },
            removedTemplateIds: []
          }),
          listBlockTemplates: async () => [],
          discoverCreatableAgentProviders: async () => [],
          getAgentProviderPreferences: async () => ({ disabledProviderIds: [] }),
          listWorkspaceInitializations: async () => [{ ...f.details, initialization: operation }]
        }
      })
      const { result } = renderController(f.workbench, create)
      const close = vi.fn()
      render(result.current.renderSettings([f.workbench], close), {
        wrapper: WorkspaceSettingsHarness
      })
      fireEvent.click(await screen.findByRole('button', { name: '重试 feature' }))
      await waitFor(() => expect(close).toHaveBeenCalledOnce())
      expect(create).toHaveBeenCalledWith(f.workbench, 'feature', {
        requestId: operation.id,
        selectWorkspace: false,
        ...(baseBranch ? { baseBranch } : {})
      })
    }
  )

  it('does not apply unfinished contents on mount, workspace changes, or a newly empty graph', () => {
    const f = fixture()
    const apply = vi.fn()
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: { applyWorkspaceInitialization: apply }
    })
    const { result } = renderController(f.workbench, vi.fn())
    act(() =>
      result.current.setWorkbench({ ...f.workbench, graph: { ...f.workbench.graph, blocks: [] } })
    )
    act(() => result.current.setWorkbench(createWorkbenchSnapshot('/other', 'Other')))
    act(() => result.current.setWorkbench(f.workbench))
    expect(apply).not.toHaveBeenCalled()
  })

  it('reuses the creation request after a failure and applies only after the explicit successful result', async () => {
    const f = fixture()
    const create = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(f.workbench)
    const apply = vi.fn(async () => f.completed)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        applyWorkspaceInitialization: apply,
        listWorkspaceInitializations: vi.fn(async () => [f.details])
      }
    })
    const { result } = renderController(f.workbench, create)
    await act(async () => {
      expect(await result.current.createBranchWorkspace(f.workbench, 'feature')).toBe(false)
    })
    expect(apply).not.toHaveBeenCalled()
    await act(async () => {
      expect(await result.current.createBranchWorkspace(f.workbench, 'feature')).toBe(true)
    })
    expect(create.mock.calls[0][2].requestId).toBe(create.mock.calls[1][2].requestId)
    expect(apply).toHaveBeenCalledOnce()
  })

  it('completes the creation form while default content is still being applied', async () => {
    const f = fixture()
    let finish!: (value: WorkspaceInitializationResult) => void
    const apply = vi.fn(
      () =>
        new Promise<WorkspaceInitializationResult>((resolve) => {
          finish = resolve
        })
    )
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        applyWorkspaceInitialization: apply,
        listWorkspaceInitializations: async () => [f.details]
      }
    })
    const { result } = renderController(
      f.workbench,
      vi.fn(async () => f.workbench)
    )
    const closed = vi.fn()
    await act(async () => {
      void result.current.createBranchWorkspace(f.workbench, 'feature').then(closed)
    })
    try {
      expect(apply).toHaveBeenCalledOnce()
      expect(closed).toHaveBeenCalledWith(true)
      expect(result.current.workbench?.initialization?.stage).not.toBe('complete')
    } finally {
      await act(async () => finish(f.completed))
    }
    await waitFor(() => expect(result.current.workbench?.initialization?.stage).toBe('complete'))
  })

  it('keeps the user’s viewport after leaving and returning while defaults are pending', async () => {
    const f = fixture()
    let finish!: (value: WorkspaceInitializationResult) => void
    const apply = vi.fn(
      () =>
        new Promise<WorkspaceInitializationResult>((resolve) => {
          finish = resolve
        })
    )
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        applyWorkspaceInitialization: apply,
        listWorkspaceInitializations: async () => [f.details]
      }
    })
    const setViewport = vi.fn(async () => true)
    const instance = { getViewport: () => ({ x: 90, y: 50, zoom: 0.8 }), setViewport }
    const { result } = renderController(
      f.workbench,
      vi.fn(async () => f.workbench),
      undefined,
      instance as unknown as NonNullable<
        Parameters<typeof useWorkspaceInitialization>[0]['reactFlowInstanceRef']['current']
      >
    )
    await act(async () => {
      await result.current.createBranchWorkspace(f.workbench, 'feature')
    })
    act(() => result.current.setWorkbench(createWorkbenchSnapshot('/other', 'Other')))
    act(() => result.current.setWorkbench(f.workbench))
    await act(async () =>
      finish({
        ...f.completed,
        agents: [
          {
            agentId: 'agent',
            name: 'Agent',
            providerId: 'provider',
            projectId: f.workbench.project.id,
            workspaceId: f.workbench.graph.workspaceId,
            cleancodeMcpEnabled: false,
            layout: { position: { x: 320, y: 0 }, size: { width: 720, height: 460 } }
          }
        ]
      })
    )
    await waitFor(() => expect(result.current.workbench?.initialization?.stage).toBe('complete'))
    expect(setViewport).not.toHaveBeenCalled()
  })

  it('does not replace a newly selected workspace with a late initialization response', async () => {
    const f = fixture()
    let finish: (result: WorkspaceInitializationResult) => void = () => undefined
    const apply = vi.fn(
      () =>
        new Promise<WorkspaceInitializationResult>((resolve) => {
          finish = resolve
        })
    )
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        applyWorkspaceInitialization: apply,
        listWorkspaceInitializations: vi.fn(async () => [f.details])
      }
    })
    const { result } = renderController(
      f.workbench,
      vi.fn(async () => f.workbench)
    )
    let completion!: Promise<boolean>
    act(() => {
      completion = result.current.createBranchWorkspace(f.workbench, 'feature')
    })
    await waitFor(() => expect(apply).toHaveBeenCalledOnce())
    const other = createWorkbenchSnapshot('/other', 'Other')
    act(() => result.current.setWorkbench(other))
    await act(async () => {
      finish(f.completed)
      await completion
    })
    expect(result.current.workbench).toBe(other)
  })
})

function fixture() {
  const base = createWorkbenchSnapshot('/project', 'Project')
  const operation = WorkspaceInitialization.create({
    id: 'operation',
    projectId: base.project.id,
    projectDirectory: base.project.directory,
    workspaceId: base.graph.workspaceId,
    workspaceDirectory: base.project.directory,
    branchName: 'feature',
    mode: 'new-workspace',
    defaults: { templates: [], agents: [{ providerId: 'provider', count: 1 }] }
  })
  operation.activate()
  const workbench = {
    ...base,
    graph: { ...base.graph, blocks: [], terminalGroups: [] },
    agents: [],
    initialization: operation.toSnapshot()
  }
  return {
    workbench,
    details: { initialization: operation.toSnapshot(), templates: [] },
    completed: {
      initialization: { ...operation.toSnapshot(), stage: 'complete' as const, items: [] },
      graph: workbench.graph,
      agents: []
    }
  }
}
function renderController(
  initial: WorkbenchSnapshot,
  createWorkspace: Parameters<typeof useWorkspaceInitialization>[0]['createWorkspace'],
  notifications = { notify: vi.fn(() => ''), update: vi.fn(() => false), dismiss: vi.fn() },
  flowInstance: Parameters<
    typeof useWorkspaceInitialization
  >[0]['reactFlowInstanceRef']['current'] = null
) {
  const nodeStore = createWorkbenchNodeStore()
  return renderHook(() => {
    const [workbench, setWorkbench] = useState<WorkbenchSnapshot | null>(initial)
    const [workbenches, setWorkbenches] = useState([initial])
    const controller = useWorkspaceInitialization({
      currentWorkbench: workbench,
      notifications,
      createWorkspace,
      nodeStore,
      protectedNodeIds: new Set(),
      reactFlowInstanceRef: { current: flowInstance },
      setCurrentWorkbench: setWorkbench,
      setWorkbenches
    })
    return { ...controller, workbench, setWorkbench, workbenches }
  })
}
