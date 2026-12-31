import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { useRef } from 'react'

import type { AgentSessionSnapshot } from '../../../src/contexts/agent/application/dto/AgentSessionProtocol'
import type { TerminalSnapshot } from '../../../src/contexts/run/application/dto/TerminalModelSnapshot'
import type {
  TerminalSurface,
  TerminalSurfaceAttachment
} from '../../../src/contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'
import { TerminalSurfaceRegistry } from '../../../src/contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'
import { TerminalSurfaceRegistryProvider } from '../../../src/contexts/run/presentation/components/TerminalSurfaceRegistryProvider'
import { useAgentTerminalView } from '../../../src/presentation/app-shell/coordinators/useAgentTerminalView'
import { useAgentSessionAttachment } from '../../../src/presentation/app-shell/coordinators/useAgentSessionAttachment'
import { AppShellProviders } from '../../../src/presentation/app-shell/shell/AppShellProviders'
import { ignoreAppNotifications } from '../../../src/presentation/shared/notifications/appNotifications'
import { createDeferred } from '../../fixtures/deferred'
import {
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'

const colorPairs = [{ role: 'background', dark: 0x3a3d40, light: 0xe8eaeb }] as const
const terminalViewMockState = vi.hoisted(() => ({ surfaces: [] as TerminalSurface[] }))

vi.mock('../../../src/contexts/run/presentation/terminal-surface/terminalXtermSurface', () => ({
  createTerminalXtermSurface: vi.fn(() => {
    const surface = {
      attach: vi.fn(),
      clearSearch: vi.fn(),
      detach: vi.fn(),
      dispose: vi.fn(),
      find: vi.fn(),
      focus: vi.fn(),
      getDiagnostics: vi.fn(() => ({ pendingOutputBytes: 0, rendererState: 'dom' })),
      isBracketedPasteMode: vi.fn(() => false),
      isOutputSettled: vi.fn(() => true),
      park: vi.fn(),
      onOutputSettled: vi.fn(() => () => undefined),
      restore: vi.fn(async () => 'ready'),
      setColorPairs: vi.fn(),
      setResizeSuspended: vi.fn(),
      setScrollbackRows: vi.fn(),
      write: vi.fn()
    } as unknown as TerminalSurface
    terminalViewMockState.surfaces.push(surface)
    return surface
  })
}))

function renderAgentView(registry: TerminalSurfaceRegistry) {
  return render(
    <TerminalSurfaceRegistryProvider registry={registry}>
      <Harness session={createSession()} />
    </TerminalSurfaceRegistryProvider>
  )
}

describe('Agent shared terminal view', () => {
  beforeEach(() => {
    terminalViewMockState.surfaces = []
  })

  afterEach(() => {
    Reflect.deleteProperty(window, 'cleancode')
  })

  it('finds text in the current Agent, navigates with the keyboard and returns focus without sending input', async () => {
    const registry = new TerminalSurfaceRegistry()
    const writeAgentSession = vi.fn()
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        ...createRuntimeApi({ writeAgentSession }),
        attachTerminalView: vi.fn(async (command) => createSnapshot(command.viewId)),
        detachTerminalView: vi.fn(async () => undefined)
      }
    })
    const view = renderAgentView(registry)
    const surface = terminalViewMockState.surfaces[0]!
    await waitFor(() => expect(surface.restore).toHaveBeenCalledOnce())
    const attached = vi.mocked(surface.attach).mock.calls[0]![0]
    act(() => attached.onOpenSearch())
    const input = view.getByRole('searchbox')
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: '截图' } })
    expect(surface.find).toHaveBeenCalledWith('截图', 'incremental')
    act(() => attached.onSearchResultsChange({ resultCount: 3, resultIndex: 1 }))
    expect(view.getByText('2 / 3')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(surface.find).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(surface.find).toHaveBeenLastCalledWith('截图', 'next')
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(surface.find).toHaveBeenLastCalledWith('截图', 'previous')
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(view.queryByRole('searchbox')).toBeNull()
    expect(surface.clearSearch).toHaveBeenCalled()
    expect(surface.focus).toHaveBeenCalled()
    expect(writeAgentSession).not.toHaveBeenCalled()
    expect(surface.attach).toHaveBeenCalledTimes(1)
    act(() => attached.onOpenSearch())
    view.rerender(
      <TerminalSurfaceRegistryProvider registry={registry}>
        <Harness session={null} />
      </TerminalSurfaceRegistryProvider>
    )
    expect(view.queryByRole('searchbox')).toBeNull()
    view.unmount()
    registry.disposeAll()
  })

  it.each([
    'retained',
    'evicted',
    'RUN_SCOPE_STALE',
    'TERMINAL_SESSION_NOT_FOUND',
    'TERMINAL_MODEL_NOT_FOUND'
  ])('handles a return to an Agent view (%s)', async (state) => {
    const registry = new TerminalSurfaceRegistry()
    const attachAgentSession = vi
      .fn()
      .mockResolvedValueOnce(createSession())
      .mockRejectedValue(new Error('runtime unavailable'))
    const attachTerminalView = vi.fn(async (command) => createSnapshot(command.viewId))
    const resizeAgentSession = vi.fn(async () => undefined)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        ...createRuntimeApi({ attachAgentSession, resizeAgentSession }),
        attachTerminalView,
        detachTerminalView: vi.fn(async () => undefined)
      }
    })
    const tree = (visible: boolean) => (
      <AppShellProviders notifications={ignoreAppNotifications} terminalSurfaceRegistry={registry}>
        {visible && <AttachmentHarness />}
      </AppShellProviders>
    )
    const view = render(tree(true))
    await waitFor(() => expect(attachTerminalView).toHaveBeenCalledOnce())
    await waitFor(() =>
      expect(
        terminalViewMockState.surfaces.some(
          (surface) => vi.mocked(surface.restore).mock.calls.length > 0
        )
      ).toBe(true)
    )
    for (const surface of terminalViewMockState.surfaces) surface.retain = vi.fn(() => true)
    view.rerender(tree(false))
    if (state !== 'retained') {
      registry.forget(createSnapshotIdentity())
      await act(async () => {})
    }
    const rejected = state !== 'retained' && state !== 'evicted'
    if (rejected) {
      attachTerminalView.mockRejectedValueOnce(new Error(state))
    }
    const surfacesBefore = terminalViewMockState.surfaces.length
    view.rerender(tree(true))
    if (state === 'evicted') {
      const surface = terminalViewMockState.surfaces.at(-1)!
      const attachment = vi.mocked(surface.attach).mock.calls[0]![0]
      attachment.onDimensionsChange({ columns: 88, rows: 24 })
      await act(async () => {})
      expect(resizeAgentSession).not.toHaveBeenCalled()
    }
    expect(view.getByTestId('attachment-session').textContent).toBe('agent-session-1')
    expect(terminalViewMockState.surfaces.length - surfacesBefore).toBe(
      state === 'retained' ? 0 : 1
    )
    expect(attachAgentSession).toHaveBeenCalledOnce()
    await waitFor(() =>
      expect(attachTerminalView).toHaveBeenCalledTimes(state === 'retained' ? 1 : 2)
    )
    if (rejected) {
      await waitFor(() => expect(view.getByTestId('attachment-session').textContent).toBe('empty'))
      expect(attachAgentSession).toHaveBeenCalledTimes(2)
      expect(attachTerminalView).toHaveBeenCalledTimes(2)
    } else expect(attachAgentSession).toHaveBeenCalledOnce()
    view.unmount()
    registry.disposeAll()
  })

  it('resumes a retained Agent view without attach or replay and keeps hidden query responses live', async () => {
    const registry = new TerminalSurfaceRegistry(undefined, () => 'hot-agent-view')
    const attachTerminalView = vi.fn(async (command) => createSnapshot(command.viewId))
    const detachTerminalView = vi.fn(async () => undefined)
    const writeAgentSession = vi.fn(async () => undefined)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        ...createRuntimeApi({ writeAgentSession }),
        attachTerminalView,
        detachTerminalView
      }
    })
    const mount = () => renderAgentView(registry)
    const first = mount()
    await waitFor(() => expect(terminalViewMockState.surfaces[0]?.restore).toHaveBeenCalledOnce())
    const surface = terminalViewMockState.surfaces[0]!
    surface.retain = vi.fn(() => true)
    first.unmount()
    expect(surface.retain).toHaveBeenCalledOnce()
    const handlers = vi.mocked(surface.retain).mock.calls[0]![0]
    handlers.onInput('\x1b[1;1R')
    await waitFor(() =>
      expect(writeAgentSession).toHaveBeenCalledWith({
        input: '\x1b[1;1R',
        sessionId: 'agent-session-1'
      })
    )
    const second = mount()
    expect(attachTerminalView).toHaveBeenCalledOnce()
    expect(surface.restore).toHaveBeenCalledOnce()
    expect(surface.attach).toHaveBeenLastCalledWith(expect.objectContaining({ resume: true }))
    expect(detachTerminalView).not.toHaveBeenCalled()
    second.unmount()
    registry.disposeAll()
  })

  it('uses the Run view protocol for restore, sequenced output, input, resize, and cleanup', async () => {
    const registry = new TerminalSurfaceRegistry(undefined, () => 'agent-view-1')
    const attached = createDeferred<void>()
    const attachTerminalView = vi.fn(async ({ viewId }: { viewId: string }) => {
      await attached.promise
      return createSnapshot(viewId)
    })
    const detachTerminalView = vi.fn(async () => undefined)
    const openTerminalLink = vi.fn(async () => ({
      kind: 'external' as const,
      target: 'https://example.com/agent'
    }))
    const previewTerminalFile = vi.fn(async () => null)
    const resizeAgentSession = vi.fn(async () => undefined)
    const writeAgentSession = vi.fn(async () => undefined)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        ...createRuntimeApi({ resizeAgentSession, writeAgentSession }),
        attachTerminalView,
        detachTerminalView,
        openTerminalLink,
        previewTerminalFile
      }
    })

    const view = renderAgentView(registry)

    await waitFor(() => expect(attachTerminalView).toHaveBeenCalledTimes(1))
    const surface = terminalViewMockState.surfaces[0]!
    const attachment = vi.mocked(surface.attach).mock.calls[0]![0] as TerminalSurfaceAttachment
    expect(attachTerminalView).toHaveBeenCalledWith({
      blockId: 'agent-1',
      generation: 3,
      owner: { id: 'agent-1', kind: 'agent' },
      projectId: 'project-1',
      runId: 'agent-terminal:agent-session-1',
      sessionId: 'terminal-session-1',
      viewId: 'agent-view-1',
      workspaceId: 'main'
    })
    act(() => {
      attachment.onInput('\x03')
      attachment.onDimensionsChange({ columns: 88, rows: 22 })
      attachment.onDimensionsChange({ columns: 104, rows: 31 })
    })
    expect(writeAgentSession).not.toHaveBeenCalled()
    expect(resizeAgentSession).not.toHaveBeenCalled()
    await act(async () => attached.resolve())
    expect(resizeAgentSession).toHaveBeenCalledOnce()
    expect(surface.restore).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'restored output', sequence: 4 })
    )

    act(() => {
      attachment.onOpenLink('https://example.com/agent')
      registry.write({
        output: { data: 'live output', sequence: 5 },
        scope: createSnapshotIdentity(),
        sessionId: 'terminal-session-1',
        viewId: 'agent-view-1'
      })
    })

    await waitFor(() =>
      expect(writeAgentSession).toHaveBeenCalledWith({
        input: '\x03',
        sessionId: 'agent-session-1'
      })
    )
    expect(resizeAgentSession).toHaveBeenCalledWith({
      columns: 104,
      rows: 31,
      sessionId: 'agent-session-1'
    })
    expect(openTerminalLink).toHaveBeenCalledWith({
      blockId: 'agent-1',
      generation: 3,
      owner: { id: 'agent-1', kind: 'agent' },
      projectId: 'project-1',
      rawTarget: 'https://example.com/agent',
      runId: 'agent-terminal:agent-session-1',
      sessionId: 'terminal-session-1',
      viewId: 'agent-view-1',
      workspaceId: 'main'
    })
    await attachment.preview!.load('shot.png', 'image')
    expect(previewTerminalFile).toHaveBeenCalledWith({
      ...attachTerminalView.mock.calls[0]![0],
      rawTarget: 'shot.png',
      kind: 'image'
    })
    expect(surface.write).toHaveBeenCalledWith({ data: 'live output', sequence: 5 })

    expect(surface.setColorPairs).toHaveBeenLastCalledWith(colorPairs)
    const exitedSession = createSession()
    view.rerender(
      <TerminalSurfaceRegistryProvider registry={registry}>
        <Harness
          session={{
            ...exitedSession,
            runtime: {
              ...exitedSession.runtime,
              launch: { ...exitedSession.runtime.launch, exitCode: 0, status: 'exited' },
              revision: exitedSession.runtime.revision + 1
            }
          }}
        />
      </TerminalSurfaceRegistryProvider>
    )

    expect(attachTerminalView).toHaveBeenCalledTimes(1)
    expect(surface.detach).not.toHaveBeenCalled()
    expect(surface.setColorPairs).toHaveBeenLastCalledWith(undefined)

    attachTerminalView.mockRejectedValueOnce(new Error('unavailable'))
    await act(async () => {
      attachment.onRestoreRequired()
      attachment.onInput('during failed restore')
    })
    attachment.onInput('without a view')
    await act(async () => attachment.onRestoreRequired())
    expect(attachTerminalView).toHaveBeenCalledTimes(3)
    expect(surface.restore).toHaveBeenCalledTimes(2)
    expect(writeAgentSession).toHaveBeenCalledOnce()

    view.unmount()
    await waitFor(() => expect(detachTerminalView).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(surface.park).toHaveBeenCalledTimes(1))
    expect(surface.dispose).not.toHaveBeenCalled()
    registry.disposeAll()
  })

  it('coalesces high-frequency terminal input inside one rendering frame', async () => {
    const registry = new TerminalSurfaceRegistry(undefined, () => 'agent-view-1')
    const writeAgentSession = vi.fn(async () => undefined)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        ...createRuntimeApi({ writeAgentSession }),
        attachTerminalView: vi.fn(async (command) => createSnapshot(command.viewId)),
        detachTerminalView: vi.fn(async () => undefined)
      }
    })
    const view = renderAgentView(registry)
    await waitFor(() => expect(terminalViewMockState.surfaces).toHaveLength(1))
    const surface = terminalViewMockState.surfaces[0]!
    await waitFor(() => expect(surface.restore).toHaveBeenCalled())
    const attachment = vi.mocked(surface.attach).mock.calls[0]![0] as TerminalSurfaceAttachment

    vi.useFakeTimers()
    try {
      act(() => {
        attachment.onInput('\u001b[<64;10;5M')
        attachment.onInput('\u001b[<64;10;5M')
        attachment.onInput('\u001b[<65;10;5M')
      })
      expect(writeAgentSession).not.toHaveBeenCalled()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(16)
      })

      expect(writeAgentSession).toHaveBeenCalledOnce()
      expect(writeAgentSession).toHaveBeenCalledWith({
        input: '\u001b[<64;10;5M\u001b[<64;10;5M\u001b[<65;10;5M',
        sessionId: 'agent-session-1'
      })
      await act(async () => {
        attachment.onInput('just before switching')
        view.unmount()
        attachment.onInput('after unmount')
        await vi.advanceTimersByTimeAsync(16)
      })
      expect(writeAgentSession).toHaveBeenCalledTimes(2)
      expect(writeAgentSession).toHaveBeenLastCalledWith({
        input: 'just before switching',
        sessionId: 'agent-session-1'
      })
    } finally {
      vi.useRealTimers()
      view.unmount()
      registry.disposeAll()
    }
  })

  it('abandons a stale identity and attaches once when the next generation arrives', async () => {
    let viewSequence = 0
    const registry = new TerminalSurfaceRegistry(undefined, () => `agent-view-${++viewSequence}`)
    const attachTerminalView = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('Terminal view no longer matches the current runtime scope.'), {
          code: 'RUN_SCOPE_STALE',
          isExpected: true
        })
      )
      .mockImplementationOnce(async (command) => createSnapshot(command.viewId))
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        ...createRuntimeApi(),
        attachTerminalView,
        detachTerminalView: vi.fn(async () => undefined)
      }
    })

    const view = renderAgentView(registry)
    const viewport = view.container.firstElementChild as HTMLElement

    await waitFor(() => expect(attachTerminalView).toHaveBeenCalledOnce())
    expect(viewport).toHaveAttribute('data-agent-terminal-session-id', 'agent-session-1')
    expect(viewport).toHaveAttribute('data-agent-terminal-view-session-id', 'terminal-session-1')
    expect(viewport).toHaveAttribute('data-terminal-attached-session-id', 'terminal-session-1')
    expect(terminalViewMockState.surfaces[0]?.restore).not.toHaveBeenCalled()

    const nextSession = createSession()
    view.rerender(
      <TerminalSurfaceRegistryProvider registry={registry}>
        <Harness
          session={{
            ...nextSession,
            runtime: {
              ...nextSession.runtime,
              revision: 2,
              terminal: {
                ...nextSession.runtime.terminal,
                viewIdentity: {
                  ...nextSession.runtime.terminal.viewIdentity!,
                  generation: 4,
                  runId: 'agent-terminal:agent-session-2',
                  sessionId: 'terminal-session-2'
                }
              }
            }
          }}
        />
      </TerminalSurfaceRegistryProvider>
    )

    await waitFor(() => expect(attachTerminalView).toHaveBeenCalledTimes(2))
    expect(attachTerminalView.mock.calls[1]?.[0]).toMatchObject({
      generation: 4,
      runId: 'agent-terminal:agent-session-2',
      sessionId: 'terminal-session-2'
    })
    expect(terminalViewMockState.surfaces.at(-1)?.restore).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'restored output' })
    )
    expect(viewport).toHaveAttribute('data-agent-terminal-session-id', 'agent-session-1')
    expect(viewport).toHaveAttribute('data-agent-terminal-view-session-id', 'terminal-session-2')
    expect(viewport).toHaveAttribute('data-terminal-attached-session-id', 'terminal-session-2')
    view.unmount()
    registry.disposeAll()
  })

  it('measures the visible grid before an Agent terminal identity exists', () => {
    const registry = new TerminalSurfaceRegistry(undefined, () => 'agent-view-1')
    const onDimensionsChange = vi.fn()
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: createRuntimeApi()
    })

    const view = render(
      <TerminalSurfaceRegistryProvider registry={registry}>
        <Harness onDimensionsChange={onDimensionsChange} session={null} />
      </TerminalSurfaceRegistryProvider>
    )

    const surface = terminalViewMockState.surfaces[0]!
    const attachment = vi.mocked(surface.attach).mock.calls[0]![0] as TerminalSurfaceAttachment
    act(() => attachment.onDimensionsChange({ columns: 112, rows: 34 }))

    expect(onDimensionsChange).toHaveBeenCalledWith({ columns: 112, rows: 34 })
    view.unmount()
    expect(surface.detach).toHaveBeenCalledTimes(1)
    expect(surface.dispose).toHaveBeenCalledTimes(1)
    registry.disposeAll()
  })

  it('replaces the measurement attachment marker with the final Agent session identity', async () => {
    const registry = new TerminalSurfaceRegistry(undefined, () => 'agent-view-1')
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        ...createRuntimeApi(),
        attachTerminalView: vi.fn(async (command) => createSnapshot(command.viewId)),
        detachTerminalView: vi.fn(async () => undefined)
      }
    })

    const view = render(
      <TerminalSurfaceRegistryProvider registry={registry}>
        <Harness session={null} />
      </TerminalSurfaceRegistryProvider>
    )
    const viewport = view.container.firstElementChild as HTMLElement
    const measurementSurface = terminalViewMockState.surfaces[0]!

    expect(viewport).not.toHaveAttribute('data-terminal-attached-session-id')
    viewport.setAttribute('data-terminal-attached-session-id', 'stale-measurement')

    view.rerender(
      <TerminalSurfaceRegistryProvider registry={registry}>
        <Harness session={createSession()} />
      </TerminalSurfaceRegistryProvider>
    )

    await waitFor(() =>
      expect(viewport).toHaveAttribute('data-terminal-attached-session-id', 'terminal-session-1')
    )
    expect(measurementSurface.detach).toHaveBeenCalledOnce()

    view.unmount()
    expect(viewport).not.toHaveAttribute('data-terminal-attached-session-id')
    registry.disposeAll()
  })
})

function Harness({
  onDimensionsChange = () => undefined,
  session
}: {
  readonly onDimensionsChange?: (dimensions: {
    readonly columns: number
    readonly rows: number
  }) => void
  readonly session: AgentSessionSnapshot | null
}) {
  const dimensionsRef = useRef(null)
  const terminalElementRef = useRef<HTMLDivElement | null>(null)
  const { search } = useAgentTerminalView({
    colorPairs,
    dimensionsRef,
    enabled: true,
    onDimensionsChange,
    session,
    terminalElementRef,
    workspaceKey: 'project-1\0main\0\0agent-1'
  })
  return (
    <>
      {search}
      <div
        data-agent-terminal-session-id={session?.sessionId}
        data-agent-terminal-view-session-id={session?.runtime.terminal.viewIdentity?.sessionId}
        ref={terminalElementRef}
      />
    </>
  )
}

function AttachmentHarness() {
  const workbench = createWorkbenchSnapshot('/repo/app', '1')
  const dimensionsRef = useRef(null)
  const terminalElementRef = useRef<HTMLDivElement | null>(null)
  const workspaceKey = 'project-1\0main\0agent\0agent-1'
  const { session, onTerminalMeasured, onStaleView } = useAgentSessionAttachment({
    activeAgent: {
      agentId: 'agent-1',
      name: 'Agent 1',
      providerId: 'codex',
      projectId: 'project-1',
      workspaceId: 'main',
      cleancodeMcpEnabled: true,
      layout: { position: { x: 0, y: 0 }, size: { width: 640, height: 360 } }
    },
    currentWorkbench: workbench,
    currentWorkspace: workbench.project.workspaces[0]!,
    currentWorkspaceKey: workspaceKey,
    dimensionsRef
  })
  useAgentTerminalView({
    dimensionsRef,
    enabled: true,
    session,
    terminalElementRef,
    workspaceKey,
    onStaleView,
    onDimensionsChange: onTerminalMeasured
  })
  return (
    <>
      <span data-testid="attachment-session">{session?.sessionId ?? 'empty'}</span>
      <div ref={terminalElementRef} />
    </>
  )
}

function createSession(): AgentSessionSnapshot {
  return {
    agentId: 'agent-1',
    gitBranch: null,
    projectDirectory: '/repo/app',
    projectId: 'project-1',
    providerId: 'codex',
    providerSessionRef: null,
    runtime: {
      activity: { status: 'idle' },
      binding: { status: 'unbound' },
      launch: {
        exitCode: null,
        failureKind: null,
        generation: 1,
        launchId: 'launch-1',
        status: 'running'
      },
      mcp: { status: 'ready' },
      revision: 1,
      terminal: {
        exitCode: null,
        processId: 42,
        status: 'running',
        stopReason: null,
        viewIdentity: {
          blockId: 'agent-1',
          generation: 3,
          owner: { id: 'agent-1', kind: 'agent' },
          projectId: 'project-1',
          runId: 'agent-terminal:agent-session-1',
          sessionId: 'terminal-session-1',
          workspaceId: 'main'
        }
      }
    },
    sessionId: 'agent-session-1',
    terminalSourceTheme: 'light',
    workspaceDirectory: '/repo/app',
    workspaceId: 'main'
  }
}

function createSnapshot(viewId: string): TerminalSnapshot {
  return {
    content: 'restored output',
    dimensions: { columns: 88, rows: 24 },
    identity: createSnapshotIdentity(),
    modes: {
      applicationCursorKeysMode: false,
      applicationKeypadMode: false,
      bracketedPasteMode: false,
      insertMode: false,
      mouseTrackingMode: 'none',
      originMode: false,
      reverseWraparoundMode: false,
      sendFocusMode: false,
      synchronizedOutputMode: false,
      wraparoundMode: true
    },
    restoreMarker: { sequence: 4, viewId },
    scrollbackRows: 1000,
    sequence: 4,
    terminalSourceTheme: 'light',
    title: '',
    transcript: 'restored output',
    unicodeVersion: '11',
    workingDirectory: '/repo/app'
  }
}

function createSnapshotIdentity() {
  return {
    blockId: 'agent-1',
    generation: 3,
    gitBranch: null,
    owner: { id: 'agent-1', kind: 'agent' as const },
    projectDirectory: '/repo/app',
    projectId: 'project-1',
    runId: 'agent-terminal:agent-session-1',
    sessionId: 'terminal-session-1',
    workspaceDirectory: '/repo/app',
    workspaceId: 'main'
  }
}
