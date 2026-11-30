import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { onTestFinished } from 'vitest'
import type * as ReactFlowModule from '@xyflow/react'
import type { ComponentType, ReactNode } from 'react'

import {
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'
import type { TerminalSessionSnapshot } from '../../../src/contexts/run/application/dto/TerminalSessionSnapshot'
import { terminalWorkspaceFallbackIntervalMs } from '../../../src/presentation/app-shell/coordinators/useTerminalWorkspaceSynchronization'
import { AppShell } from '../../../src/presentation/app-shell/shell/AppShell'
import type { WorkbenchSnapshot } from '../../../src/presentation/app-shell/types/workbenchSnapshot'

vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactFlowModule>()
  const React = await import('react')

  return {
    ...actual,
    Background: () => null,
    Controls: () => null,
    Handle: () => null,
    useUpdateNodeInternals: () => () => undefined,
    NodeResizeControl: () => null,
    Panel: ({ children }: { readonly children?: ReactNode }) =>
      React.createElement('div', null, children),
    ReactFlow: ({ children, nodes = [], nodeTypes = {}, onInit }: MockReactFlowProps) => {
      const hasInitializedRef = React.useRef(false)

      React.useEffect(() => {
        if (hasInitializedRef.current) {
          return
        }

        hasInitializedRef.current = true
        onInit?.(createMockReactFlowInstance())
      }, [onInit])

      return React.createElement(
        'div',
        { 'data-testid': 'mock-react-flow' },
        nodes.map((node) => {
          const NodeComponent = node.type ? nodeTypes[node.type] : undefined

          return NodeComponent
            ? React.createElement(NodeComponent, {
                id: node.id,
                type: node.type,
                data: node.data,
                dragging: false,
                zIndex: node.zIndex ?? 0,
                selectable: true,
                deletable: true,
                selected: node.selected ?? false,
                draggable: true,
                isConnectable: false,
                positionAbsoluteX: node.position.x,
                positionAbsoluteY: node.position.y,
                key: node.id
              })
            : null
        }),
        children
      )
    }
  }
})

describe('app shell worktree directory synchronization', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: undefined
    })
  })

  it('switches to the worktree matching a running terminal cwd without terminating terminals', async () => {
    const workbench = createWorkbenchWithTerminal('main')
    const switchedWorkbench = createWorkbenchWithTerminal('feature/sidebar')
    const startTerminal = vi.fn(async () =>
      createTerminalSessionSnapshot('session-main', 'main', '/tmp/alpha-project')
    )
    const listTerminalWorkingDirectories = vi.fn(async () => [
      createTerminalWorkingDirectorySnapshot(
        'session-main',
        '/tmp/alpha-project-worktrees/feature-sidebar/src'
      )
    ])
    const switchBranchWorkspace = vi.fn(async () => switchedWorkbench)
    const terminateTerminal = vi.fn()

    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        listWorkbenches: vi.fn(async () => [workbench]),
        listTerminalWorkingDirectories,
        startTerminal,
        switchBranchWorkspace,
        terminateTerminal
      })
    })

    render(<AppShell />)

    await openTerminalActions()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Terminal 1 重开空终端会话' }))

    await waitFor(() => expect(startTerminal).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(listTerminalWorkingDirectories).toHaveBeenCalledWith({
        sessionIds: ['session-main']
      })
    )
    await waitFor(() =>
      expect(switchBranchWorkspace).toHaveBeenCalledWith({
        projectDirectory: '/tmp/alpha-project',
        workspaceId: 'feature/sidebar'
      })
    )
    expect(terminateTerminal).not.toHaveBeenCalled()
    await screen.findByText('/tmp/alpha-project-worktrees/feature-sidebar')
  })

  it('switches immediately when the terminal model publishes a working-directory event', async () => {
    const workbench = createWorkbenchWithTerminal('main')
    const switchedWorkbench = createWorkbenchWithTerminal('feature/sidebar')
    const startTerminal = vi.fn(async () =>
      createTerminalSessionSnapshot('session-main', 'main', '/tmp/alpha-project')
    )
    let publishWorkingDirectory: ((event: unknown) => void) | undefined
    const onTerminalWorkingDirectoryChanged = vi.fn((listener: (event: unknown) => void) => {
      publishWorkingDirectory = listener
      return vi.fn()
    })
    const switchBranchWorkspace = vi.fn(async () => switchedWorkbench)

    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        listWorkbenches: vi.fn(async () => [workbench]),
        listTerminalWorkingDirectories: vi.fn(async () => []),
        onTerminalWorkingDirectoryChanged,
        startTerminal,
        switchBranchWorkspace
      })
    })

    render(<AppShell />)
    await openTerminalActions()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Terminal 1 重开空终端会话' }))
    await waitFor(() => expect(onTerminalWorkingDirectoryChanged).toHaveBeenCalledOnce())

    act(() => {
      publishWorkingDirectory?.({
        revision: 1,
        scope: createTerminalSessionSnapshot('session-main', 'main', '/tmp/alpha-project'),
        sessionId: 'session-main',
        workingDirectory: '/tmp/alpha-project-worktrees/feature-sidebar/src'
      })
    })

    await waitFor(() =>
      expect(switchBranchWorkspace).toHaveBeenCalledWith({
        projectDirectory: '/tmp/alpha-project',
        workspaceId: 'feature/sidebar'
      })
    )
  })

  it('creates a terminal block in the matched worktree when the target graph has no host block', async () => {
    const workbench = createWorkbenchWithTerminal('main')
    const switchedWorkbench = createWorkbenchWithTerminal('feature/sidebar', {
      withoutTerminal: true
    })
    const createdGraph = {
      ...switchedWorkbench.graph,
      blocks: [
        {
          id: 'terminal-worktree',
          type: 'terminal' as const,
          name: 'Terminal 1',
          description: '本地终端',
          launchCommand: '',
          position: { x: 160, y: 220 },
          size: { width: 420, height: 306 }
        }
      ]
    }
    const startTerminal = vi.fn(async () =>
      createTerminalSessionSnapshot('session-main', 'main', '/tmp/alpha-project')
    )
    const listTerminalWorkingDirectories = vi.fn(async () => [
      createTerminalWorkingDirectorySnapshot(
        'session-main',
        '/tmp/alpha-project-worktrees/feature-sidebar/src'
      )
    ])
    const createTerminalBlock = vi.fn(async () => createdGraph)
    const updateTerminalDefinition = vi.fn(async () => createdGraph)
    const switchBranchWorkspace = vi.fn(async () => switchedWorkbench)

    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        createTerminalBlock,
        listWorkbenches: vi.fn(async () => [workbench]),
        listTerminalWorkingDirectories,
        startTerminal,
        switchBranchWorkspace
      })
    })
    Object.assign(window.cleancode!, { updateTerminalDefinition })

    render(<AppShell />)

    await openTerminalActions()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Terminal 1 重开空终端会话' }))

    await waitFor(() =>
      expect(createTerminalBlock).toHaveBeenCalledWith({
        projectDirectory: '/tmp/alpha-project',
        workspaceId: 'feature/sidebar',
        name: 'Terminal 1',
        description: '本地终端',
        position: { x: 160, y: 220 }
      })
    )
    await waitFor(() =>
      expect(updateTerminalDefinition).toHaveBeenCalledWith({
        projectDirectory: '/tmp/alpha-project',
        workspaceId: 'feature/sidebar',
        blockId: 'terminal-worktree',
        name: 'Terminal 1',
        description: '本地终端',
        launchCommand: '',
        executionConfig: { mode: 'task', successExitCodes: [0], timeoutMs: null }
      })
    )
    await screen.findByText('/tmp/alpha-project-worktrees/feature-sidebar')
    await openTerminalActions()
    await screen.findByRole('menuitem', { name: 'Terminal 1 停止当前命令' })
  })

  it('keeps a manually selected workspace when an existing terminal cwd still points at a worktree', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const workbench = createWorkbenchWithTerminal('main')
    const session = createTerminalSessionSnapshot('session-main', 'main', '/tmp/alpha-project')
    const startTerminal = vi.fn(async () => session)
    let workingDirectory = session.workingDirectory
    const listTerminalWorkingDirectories = vi.fn(
      async (command: { readonly sessionIds: readonly string[] }) =>
        command.sessionIds.map((id) => createTerminalWorkingDirectorySnapshot(id, workingDirectory))
    )
    const switchBranchWorkspace = vi.fn(async (command) =>
      createWorkbenchWithTerminal(command.workspaceId)
    )

    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        listWorkbenches: vi.fn(async () => [workbench]),
        listTerminalWorkingDirectories,
        startTerminal,
        switchBranchWorkspace
      })
    })

    render(<AppShell />)

    await openTerminalActions()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Terminal 1 重开空终端会话' }))

    await waitFor(() =>
      expect(listTerminalWorkingDirectories).toHaveBeenCalledWith({ sessionIds: ['session-main'] })
    )
    fireEvent.click(await screen.findByRole('button', { name: 'feature/sidebar 独立工作区' }))
    await waitFor(() =>
      expect(switchBranchWorkspace).toHaveBeenCalledWith({
        projectDirectory: '/tmp/alpha-project',
        workspaceId: 'feature/sidebar'
      })
    )

    workingDirectory = '/tmp/alpha-project-worktrees/feature-sidebar/src'
    fireEvent.click(await screen.findByRole('button', { name: '切换到默认工作区 main' }))

    await waitFor(() =>
      expect(switchBranchWorkspace).toHaveBeenCalledWith({
        projectDirectory: '/tmp/alpha-project',
        workspaceId: 'main'
      })
    )
    const queriesBeforeFallback = listTerminalWorkingDirectories.mock.calls.length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(terminalWorkspaceFallbackIntervalMs)
    })
    const fallbackQueries = listTerminalWorkingDirectories.mock.calls.slice(queriesBeforeFallback)
    expect(fallbackQueries.flatMap(([command]) => command.sessionIds)).toContain('session-main')
    expect(switchBranchWorkspace.mock.calls.map(([command]) => command.workspaceId)).toEqual([
      'feature/sidebar',
      'main'
    ])
  })
})

interface MockReactFlowNode {
  readonly id: string
  readonly type?: string
  readonly data: unknown
  readonly selected?: boolean
  readonly position: { readonly x: number; readonly y: number }
  readonly zIndex?: number
}

interface MockReactFlowProps {
  readonly children?: ReactNode
  readonly nodes?: readonly MockReactFlowNode[]
  readonly nodeTypes?: Record<string, ComponentType<MockReactFlowNodeProps>>
  readonly onInit?: (instance: MockReactFlowInstance) => void
}

interface MockReactFlowNodeProps extends Omit<MockReactFlowNode, 'position'> {
  readonly dragging: boolean
  readonly zIndex: number
  readonly selectable: boolean
  readonly deletable: boolean
  readonly draggable: boolean
  readonly isConnectable: boolean
  readonly positionAbsoluteX: number
  readonly positionAbsoluteY: number
}

interface MockReactFlowInstance {
  readonly getNode: () => undefined
  readonly getViewport: () => { readonly x: number; readonly y: number; readonly zoom: number }
  readonly getZoom: () => number
  readonly setCenter: () => Promise<void>
  readonly setViewport: () => Promise<void>
  readonly zoomOut: () => Promise<void>
  readonly zoomIn: () => Promise<void>
  readonly fitView: () => Promise<void>
}

function createMockReactFlowInstance(): MockReactFlowInstance {
  return {
    getNode: () => undefined,
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    getZoom: () => 1,
    setCenter: async () => undefined,
    setViewport: async () => undefined,
    zoomOut: async () => undefined,
    zoomIn: async () => undefined,
    fitView: async () => undefined
  }
}

function createWorkbenchWithTerminal(
  currentWorkspaceId: string,
  options: { readonly withoutTerminal?: boolean } = {}
): WorkbenchSnapshot {
  const isMainWorkspace = currentWorkspaceId === 'main'
  const workbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project', {
    workspaceId: currentWorkspaceId,
    workspaceDirectory: isMainWorkspace
      ? '/tmp/alpha-project'
      : '/tmp/alpha-project-worktrees/feature-sidebar',
    gitBranch: isMainWorkspace ? 'main' : 'feature/sidebar',
    workspaces: [
      {
        workspaceId: 'main',
        workspaceKind: 'default',
        displayName: 'main',
        directory: '/tmp/alpha-project',
        gitBranch: 'main',
        isCurrent: isMainWorkspace
      },
      {
        workspaceId: 'feature/sidebar',
        workspaceKind: 'linked-worktree',
        displayName: 'feature/sidebar',
        directory: '/tmp/alpha-project-worktrees/feature-sidebar',
        gitBranch: 'feature/sidebar',
        isCurrent: !isMainWorkspace
      }
    ]
  })

  return {
    ...workbench,
    graph: {
      ...workbench.graph,
      blocks: options.withoutTerminal
        ? []
        : [
            {
              id: 'terminal-1',
              type: 'terminal',
              name: 'Terminal 1',
              description: '本地终端',
              launchCommand: '',
              position: { x: 160, y: 220 },
              size: { width: 420, height: 306 }
            }
          ]
    }
  }
}

function createTerminalSessionSnapshot(
  sessionId: string,
  workspaceId: string,
  workingDirectory: string
): TerminalSessionSnapshot {
  const workspaceDirectory =
    workspaceId === 'main' ? '/tmp/alpha-project' : '/tmp/alpha-project-worktrees/feature-sidebar'

  return {
    id: sessionId,
    projectId: 'project-alpha-project',
    projectDirectory: '/tmp/alpha-project',
    workspaceDirectory,
    gitBranch: workspaceId === 'main' ? 'main' : 'feature/sidebar',
    blockId: 'terminal-1',
    sessionId,
    runId: `${sessionId}-run`,
    generation: 1,
    terminalBlockId: 'terminal-1',
    workspaceId,
    workingDirectory,
    processId: 1001,
    status: 'running',
    kind: 'interactive',
    retentionPolicy: 'terminate-on-application-exit',
    recoveryKind: 'fresh',
    terminalSourceTheme: 'dark',
    inputHistory: [],
    exitCode: null,
    failureReason: null
  }
}

function createTerminalWorkingDirectorySnapshot(sessionId: string, workingDirectory: string) {
  return {
    sessionId,
    workingDirectory
  }
}

async function openTerminalActions(): Promise<void> {
  const trigger = await screen.findByRole('button', { name: 'Terminal 1 更多终端操作' })
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger)
}
