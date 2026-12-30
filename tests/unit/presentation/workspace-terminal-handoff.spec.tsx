import { createGraph } from '../../fixtures/presentation/workbenchCanvasContextMenuGraph'
import type { TerminalViewState } from '../../../src/contexts/run/presentation/view-models/TerminalPresentationTypes'
import { act, render } from '@testing-library/react'
import { createRef, useRef } from 'react'

import { TerminalSurfaceRegistryProvider } from '../../../src/contexts/run/presentation/components/TerminalSurfaceRegistryProvider'
import {
  TerminalSurfaceRegistry,
  type TerminalSurface,
  type TerminalSurfaceAttachment
} from '../../../src/contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'
import { createTerminalXtermSurface } from '../../../src/contexts/run/presentation/terminal-surface/terminalXtermSurface'
import { AgentSessionBindingContext } from '../../../src/presentation/app-shell/coordinators/agentSessionBindingContext'
import { AgentSessionBindingStore } from '../../../src/presentation/app-shell/coordinators/agentSessionBindingStore'
import { useAgentTerminalView } from '../../../src/presentation/app-shell/coordinators/useAgentTerminalView'
import type { PrepareRestoredViews } from '../../../src/presentation/app-shell/coordinators/useBranchWorkspaceActions'
import { WorkspaceTerminalHandoff } from '../../../src/presentation/app-shell/shell/WorkspaceTerminalHandoff'
import { createWorkspaceKey } from '../../../src/presentation/app-shell/workbench/nodes/agent/agentConsoleModel'
import {
  createAgentSessionSnapshot,
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'

vi.mock('../../../src/contexts/run/presentation/terminal-surface/terminalXtermSurface', () => ({
  createTerminalXtermSurface: vi.fn()
}))

const agent = {
  agentId: 'agent-1',
  projectId: 'project-1',
  workspaceId: 'main',
  providerId: 'codex',
  name: 'Agent 1',
  cleancodeMcpEnabled: true,
  layout: { position: { x: 0, y: 0 }, size: { width: 640, height: 360 } }
}
const identity = {
  owner: { kind: 'agent' as const, id: agent.agentId },
  blockId: agent.agentId,
  projectId: agent.projectId,
  workspaceId: agent.workspaceId,
  generation: 1,
  runId: 'run',
  sessionId: 'pty'
}
const previous = createAgentSessionSnapshot().runtime
const session = createAgentSessionSnapshot({
  runtime: { ...previous, terminal: { ...previous.terminal, viewIdentity: identity } }
})
const target = { ...createWorkbenchSnapshot('/repo/app', '1'), agents: [agent] }
const workspaceKey = createWorkspaceKey(target, target.project.workspaces[0]!, agent.agentId)!
const grid = { columns: 88, rows: 24 }

function Foreground() {
  const terminalElementRef = useRef<HTMLDivElement>(null)
  const dimensionsRef = useRef(null)
  useAgentTerminalView({
    terminalElementRef,
    dimensionsRef,
    enabled: true,
    session,
    workspaceKey,
    onDimensionsChange: vi.fn()
  })
  return <div ref={terminalElementRef} />
}

function setup(columns = grid.columns, readSession?: () => TerminalViewState) {
  const registry = new TerminalSurfaceRegistry()
  const bindings = new AgentSessionBindingStore(registry)
  bindings.remember({ workspaceKey, session, agentName: agent.name })
  const bookmark = bindings.scrollBookmark(workspaceKey, identity)!
  bookmark.viewport = { width: 600, height: 300 }
  bookmark.topLine = 2
  const resizeAgentSession = vi.fn().mockResolvedValue(undefined)
  const attachTerminalView = vi.fn(async ({ viewId }) => ({
    restoreMarker: { viewId },
    dimensions: grid
  }))
  vi.stubGlobal('cleancode', {
    ...createRuntimeApi({ resizeAgentSession }),
    attachTerminalView,
    detachTerminalView: vi.fn().mockResolvedValue(undefined)
  })
  const dimensions = { ...grid, columns }
  const surface = {
    dimensions,
    attach: vi.fn((attachment: TerminalSurfaceAttachment) =>
      attachment.onDimensionsChange(dimensions)
    ),
    retain: vi.fn(() => true),
    setResizeSuspended: vi.fn(),
    clearSearch: vi.fn(),
    detach: vi.fn(),
    park: vi.fn(),
    dispose: vi.fn(),
    getDiagnostics: vi.fn(() => ({ pendingOutputBytes: 0, rendererState: 'dom' })),
    onOutputSettled: () => () => undefined,
    isOutputSettled: () => true,
    restore: vi.fn(async () => 'ready')
  }
  vi.mocked(createTerminalXtermSurface).mockReturnValue(surface as unknown as TerminalSurface)
  const ref = createRef<PrepareRestoredViews>()
  const lifetime = new AbortController()
  const shell = (visible = false) => (
    <TerminalSurfaceRegistryProvider registry={registry}>
      <AgentSessionBindingContext.Provider value={bindings}>
        <WorkspaceTerminalHandoff
          readSession={readSession}
          ref={ref}
          key={visible ? 'new' : 'old'}
        />
        {visible && <Foreground />}
      </AgentSessionBindingContext.Provider>
    </TerminalSurfaceRegistryProvider>
  )
  const view = render(shell())
  return { view, shell, ref, lifetime, surface, attachTerminalView, resizeAgentSession, registry }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it.each([88, 90])(
  'hands off the rendered instance and reconciles the actual PTY grid at %i columns',
  async (columns) => {
    const {
      view,
      shell,
      ref,
      lifetime,
      surface,
      attachTerminalView,
      resizeAgentSession,
      registry
    } = setup(columns)
    const ready = vi.fn()
    await act(async () => {
      void ref.current!(target, lifetime.signal)!.then(ready)
    })
    const [staged] = surface.attach.mock.calls[0]!
    expect(staged.element.closest('[inert][aria-hidden="true"]')).toHaveStyle({
      width: '600px',
      height: '300px',
      opacity: '0'
    })
    expect(staged.element.closest('.terminal-theme-projection')).toHaveClass(
      'terminal-theme-projection--measured'
    )
    expect(staged.scrollBookmark?.topLine).toBe(2)
    expect(ready).not.toHaveBeenCalled()
    expect(resizeAgentSession).not.toHaveBeenCalled()
    await act(async () => staged.onPresented!())
    expect(ready).toHaveBeenCalledOnce()
    view.rerender(shell(true))
    expect(staged.element.isConnected).toBe(false)
    expect(surface.attach.mock.calls[1]![0].resume).toBe(true)
    expect(attachTerminalView).toHaveBeenCalledOnce()
    expect(surface.restore).toHaveBeenCalledOnce()
    if (columns === grid.columns) expect(resizeAgentSession).not.toHaveBeenCalled()
    else
      expect(resizeAgentSession).toHaveBeenCalledWith({
        columns,
        rows: grid.rows,
        sessionId: session.sessionId
      })
    expect(ref.current!(target, lifetime.signal)).toBeUndefined()
    view.unmount()
    registry.disposeAll()
  }
)

async function stageMixedConsoles() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.stubGlobal('navigator', { userAgent: 'Electron' })
  const runIdentity = {
    ...identity,
    owner: undefined,
    blockId: 'combination-a',
    sessionId: 'shell'
  }
  const { view, ref, lifetime, surface, registry } = setup(88, () => ({
    status: 'running',
    runIdentity,
    sessionId: 'shell',
    output: ''
  }))
  registry.scrollBookmark(runIdentity).viewport = { width: 422, height: 286 }
  surface.attach.mockImplementation(() => undefined)
  const done = vi.fn()
  await act(async () => {
    void ref.current!({ ...target, graph: createGraph() }, lifetime.signal)!.then(done)
  })
  expect(surface.attach).toHaveBeenCalledTimes(2)
  const [first] = surface.attach.mock.calls[0]!
  const [last] = surface.attach.mock.calls[1]!
  return { first, last, done, view, registry }
}

it('keeps the old canvas while staggered renderers are still making progress', async () => {
  const { first, last, done, view, registry } = await stageMixedConsoles()
  await vi.advanceTimersByTimeAsync(320)
  first.onDimensionsChange(grid)
  await vi.advanceTimersByTimeAsync(200)
  expect(done).not.toHaveBeenCalled()
  first.onPresented!()
  await vi.advanceTimersByTimeAsync(310)
  expect(done).not.toHaveBeenCalled()
  last.onDimensionsChange(grid)
  await vi.advanceTimersByTimeAsync(200)
  expect(done).not.toHaveBeenCalled()
  await act(async () => last.onPresented!())
  expect(done).toHaveBeenCalledOnce()
  view.unmount()
  registry.disposeAll()
})

it('limits total waiting even when several consoles keep making progress', async () => {
  const { first, last, done, view, registry } = await stageMixedConsoles()
  await vi.advanceTimersByTimeAsync(400)
  first.onDimensionsChange(grid)
  await vi.advanceTimersByTimeAsync(400)
  first.onPresented!()
  await vi.advanceTimersByTimeAsync(400)
  last.onDimensionsChange(grid)
  expect(done).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(160)
  expect(done).toHaveBeenCalledOnce()
  view.unmount()
  registry.disposeAll()
})

it('falls back if a stalled renderer only repeats grid measurements', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { view, ref, lifetime, surface, registry } = setup()
  const done = vi.fn()
  await act(async () => {
    void ref.current!(target, lifetime.signal)!.then(done)
  })
  const [staged] = surface.attach.mock.calls[0]!
  await vi.advanceTimersByTimeAsync(350)
  staged.onDimensionsChange({ ...grid, columns: 90 })
  await vi.advanceTimersByTimeAsync(110)
  expect(done).toHaveBeenCalledOnce()
  await act(async () => staged.onPresented!())
  expect(done).toHaveBeenCalledOnce()
  view.unmount()
  registry.disposeAll()
})

it('rejects stale bindings and releases an interrupted preparation without waiting for a frame', async () => {
  const { view, ref, lifetime, surface, registry } = setup()
  const stale = { ...target, agents: [{ ...agent, providerId: 'other' }] }
  expect(ref.current!(stale, lifetime.signal)).toBeUndefined()
  const ready = vi.fn()
  await act(async () => {
    void ref.current!(target, lifetime.signal)!.then(ready)
  })
  const [staged] = surface.attach.mock.calls[0]!
  await act(async () => lifetime.abort())
  expect(staged.element.isConnected).toBe(false)
  expect(ready).toHaveBeenCalledOnce()
  expect(ref.current!(target, lifetime.signal)).toBeUndefined()
  view.unmount()
  registry.disposeAll()
})

it('restores only previously painted running shells in the selected workspace', async () => {
  vi.stubGlobal('navigator', { userAgent: 'Electron' })
  const graph = createGraph()
  const shellIdentity = {
    ...identity,
    owner: undefined,
    blockId: 'combination-a',
    sessionId: 'shell'
  }
  const ordinary: TerminalViewState = {
    status: 'running',
    runIdentity: shellIdentity,
    sessionId: 'shell',
    output: ''
  }
  const read = vi.fn(() => ordinary)
  const { view, ref, lifetime, surface, registry, attachTerminalView } = setup(88, read)
  const select = (value = graph) =>
    ref.current!({ ...target, agents: [], graph: value }, lifetime.signal)
  expect(select()).toBeUndefined()
  const bookmark = registry.scrollBookmark(shellIdentity)
  bookmark.viewport = { width: 422, height: 286 }
  bookmark.topLine = 14
  expect(
    select({
      ...graph,
      terminalGroups: graph.terminalGroups.map((group) => ({ ...group, isCollapsed: true }))
    })
  ).toBeUndefined()
  expect(
    select({ ...graph, blocks: graph.blocks.map((block) => ({ ...block, isCollapsed: true })) })
  ).toBeUndefined()
  read.mockReturnValue({ ...ordinary, status: 'exited' })
  expect(select()).toBeUndefined()
  read.mockReturnValue({ ...ordinary, sessionId: 'new' })
  expect(select()).toBeUndefined()
  read.mockReturnValue({ ...ordinary, runIdentity: { ...shellIdentity, workspaceId: 'other' } })
  expect(select()).toBeUndefined()
  read.mockReturnValue(ordinary)
  const done = vi.fn()
  await act(async () => {
    void select()!.then(done)
  })
  expect(attachTerminalView).toHaveBeenCalledOnce()
  const [staged] = surface.attach.mock.calls[0]!
  expect(staged.element.closest('.terminal-theme-projection')).toHaveClass(
    'terminal-theme-projection--measured'
  )
  expect(staged.scrollBookmark).toBe(bookmark)
  expect(staged.element.closest('[inert]')).toHaveStyle({ width: '422px', height: '286px' })
  expect(done).not.toHaveBeenCalled()
  await act(async () => staged.onPresented!())
  expect(done).toHaveBeenCalledOnce()
  await act(async () => lifetime.abort())
  registry.forget(shellIdentity)
  expect(select()).toBeUndefined()
  view.unmount()
  registry.disposeAll()
})
