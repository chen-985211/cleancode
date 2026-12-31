import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'

import {
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'
import { createDeferred } from '../../fixtures/deferred'
import { useProjectGitStateSynchronization } from '../../../src/presentation/app-shell/context-adapters/project/useProjectGitStateSynchronization'
import { AppShell } from '../../../src/presentation/app-shell/shell/AppShell'

describe('app shell git state synchronization', () => {
  afterEach(() => vi.unstubAllGlobals())
  beforeEach(() => {
    vi.stubGlobal(
      'DOMMatrixReadOnly',
      class {
        readonly m22 = 1
      }
    )
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: undefined
    })
  })

  it('rechecks Git when switching workspaces inside a project and rejects the previous response', async () => {
    const initial = createWorkbenchSnapshot('/alpha', 'alpha', { gitBranch: 'main' })
    const next = createWorkbenchSnapshot('/alpha', 'alpha', {
      workspaceId: 'feature',
      gitBranch: 'feature'
    })
    const first = createDeferred<typeof initial>()
    const second = createDeferred<typeof initial>()
    const synchronizeProjectGitState = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({ synchronizeProjectGitState })
    })
    const replaceWorkbench = vi.fn()
    const { rerender } = renderHook(
      (currentWorkbench) =>
        useProjectGitStateSynchronization({ currentWorkbench, replaceWorkbench }),
      { initialProps: initial }
    )
    rerender(next)
    expect(synchronizeProjectGitState).toHaveBeenCalledTimes(2)
    await act(async () => first.resolve(initial))
    expect(replaceWorkbench).not.toHaveBeenCalled()
    await act(async () => second.resolve(next))
    expect(replaceWorkbench).toHaveBeenCalledExactlyOnceWith(next)
  })

  it('refreshes the default workspace branch without terminating terminals', async () => {
    const workbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project', {
      gitBranch: 'main'
    })
    const synchronizedWorkbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project', {
      gitBranch: 'feature/free'
    })
    let resolveFirstSynchronization!: (workbench: typeof synchronizedWorkbench) => void
    const firstSynchronization = new Promise<typeof synchronizedWorkbench>((resolve) => {
      resolveFirstSynchronization = resolve
    })
    const synchronizeProjectGitState = vi
      .fn()
      .mockReturnValueOnce(firstSynchronization)
      .mockResolvedValue(null)
    const terminateTerminal = vi.fn()

    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        listWorkbenches: vi.fn(async () => [workbench]),
        synchronizeProjectGitState,
        terminateTerminal
      })
    })

    render(<AppShell />)
    const projectCard = await screen.findByRole('group', { name: '项目 alpha-project' })

    expect(within(projectCard).getByText('main')).toBeInTheDocument()
    await waitFor(() =>
      expect(synchronizeProjectGitState).toHaveBeenCalledWith({
        projectDirectory: '/tmp/alpha-project'
      })
    )
    act(() => resolveFirstSynchronization(synchronizedWorkbench))
    await waitFor(() => expect(within(projectCard).getByText('feature/free')).toBeInTheDocument())
    expect(terminateTerminal).not.toHaveBeenCalled()
  })

  it('merges synchronized git metadata without overwriting a newer workspace graph', async () => {
    const workbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project', {
      gitBranch: 'main'
    })
    const synchronizedWorkbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project', {
      gitBranch: 'feature/free'
    })
    const graphWithTerminal = {
      ...workbench.graph,
      blocks: [
        {
          id: 'terminal-new',
          type: 'terminal' as const,
          name: 'Terminal 1',
          description: 'Local terminal',
          launchCommand: '',
          position: { x: 180, y: 270 },
          size: { width: 720, height: 460 }
        }
      ]
    }
    let resolveSynchronization!: (workbench: typeof synchronizedWorkbench) => void
    const synchronization = new Promise<typeof synchronizedWorkbench>((resolve) => {
      resolveSynchronization = resolve
    })
    const synchronizeProjectGitState = vi
      .fn()
      .mockReturnValueOnce(synchronization)
      .mockResolvedValue(null)

    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi({
        createTerminalBlock: vi.fn(async () => graphWithTerminal),
        listWorkbenches: vi.fn(async () => [workbench]),
        synchronizeProjectGitState
      })
    })

    render(<AppShell />)
    await screen.findByRole('group', { name: '项目 alpha-project' })
    await waitFor(() => expect(synchronizeProjectGitState).toHaveBeenCalledOnce())

    const pane = document.querySelector<HTMLElement>('.react-flow__pane')
    if (!pane) throw new Error('Expected a React Flow pane')
    fireEvent.contextMenu(pane, { clientX: 320, clientY: 240 })
    fireEvent.click(await screen.findByRole('menuitem', { name: '新建终端' }))
    await waitFor(() =>
      expect(document.querySelector('[data-terminal-block-id="terminal-new"]')).not.toBeNull()
    )

    await act(async () => {
      resolveSynchronization(synchronizedWorkbench)
      await synchronization
    })
    await waitFor(() => expect(screen.getByText('feature/free')).toBeInTheDocument())
    expect(document.querySelector('[data-terminal-block-id="terminal-new"]')).not.toBeNull()
  })
})
