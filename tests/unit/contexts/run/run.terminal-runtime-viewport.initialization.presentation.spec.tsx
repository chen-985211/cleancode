import { act, render, waitFor } from '@testing-library/react'

import { TerminalRuntimeViewport } from '../../../../src/contexts/run/presentation/components/TerminalRuntimeViewport'
import { TerminalSurfaceRegistryProvider } from '../../../../src/contexts/run/presentation/components/TerminalSurfaceRegistryProvider'
import {
  TerminalSurfaceRegistry,
  type TerminalSurface
} from '../../../../src/contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'
import { createTerminalXtermSurface } from '../../../../src/contexts/run/presentation/terminal-surface/terminalXtermSurface'
import type { TerminalViewState } from '../../../../src/contexts/run/presentation/view-models/TerminalPresentationTypes'

vi.mock('../../../../src/contexts/run/presentation/terminal-surface/terminalXtermSurface', () => ({
  createTerminalXtermSurface: vi.fn(() => ({
    attach: vi.fn(),
    detach: vi.fn(),
    dispose: vi.fn(),
    clearSearch: vi.fn(),
    find: vi.fn(),
    focus: vi.fn(),
    getDiagnostics: vi.fn(() => ({ pendingOutputBytes: 0, rendererState: 'dom' })),
    isBracketedPasteMode: vi.fn(() => false),
    isOutputSettled: vi.fn(() => true),
    park: vi.fn(),
    onOutputSettled: vi.fn(() => () => undefined),
    restore: vi.fn(async () => 'ready' as const),
    setResizeSuspended: vi.fn(),
    setScrollbackRows: vi.fn(),
    write: vi.fn()
  }))
}))

const idle: TerminalViewState = {
  sessionId: null,
  status: 'idle',
  output: '',
  terminalSourceTheme: 'dark'
}
const identity = {
  projectId: 'project',
  workspaceId: 'main',
  blockId: 'block',
  sessionId: 'session',
  runId: 'run',
  generation: 1
}
const running: TerminalViewState = {
  ...idle,
  status: 'running',
  sessionId: identity.sessionId,
  runIdentity: identity
}

function viewport(
  session: TerminalViewState,
  registry: TerminalSurfaceRegistry,
  subscribeOutput?: React.ComponentProps<typeof TerminalRuntimeViewport>['subscribeOutput']
) {
  return (
    <TerminalSurfaceRegistryProvider registry={registry}>
      <TerminalRuntimeViewport
        blockName="Terminal"
        session={session}
        subscribeOutput={subscribeOutput}
        focusRequestId={0}
        onDimensionsChange={vi.fn()}
        onInput={vi.fn()}
        onRestart={vi.fn()}
      />
    </TerminalSurfaceRegistryProvider>
  )
}

describe('ordinary terminal first surface initialization', () => {
  let originalUserAgent: string
  beforeEach(() => {
    originalUserAgent = navigator.userAgent
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'cleancode desktop renderer'
    })
    vi.mocked(createTerminalXtermSurface).mockClear()
  })
  afterEach(() =>
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: originalUserAgent })
  )

  it('does not reopen a live scroll bookmark when viewing the transcript of a finished run', () => {
    const registry = new TerminalSurfaceRegistry()
    const bookmark = vi.spyOn(registry, 'scrollBookmark')
    const workspace = render(viewport({ ...running, status: 'exited' }, registry))
    expect(createTerminalXtermSurface).toHaveBeenCalledOnce()
    expect(bookmark).not.toHaveBeenCalled()
    workspace.unmount()
    registry.disposeAll()
  })

  it('keeps the accessible transcript intact on unrelated renders and updates it once per change', () => {
    const registry = new TerminalSurfaceRegistry()
    const initial = { ...idle, output: 'first line' }
    const workspace = render(viewport(initial, registry))
    const tail = workspace.container.querySelector('[data-terminal-output-tail]')!
    expect(tail.textContent).toBe('first line')
    const text = tail.firstChild
    const observer = new MutationObserver(() => undefined)
    observer.observe(tail, { childList: true, characterData: true, subtree: true })
    workspace.rerender(viewport({ ...initial }, registry))
    expect(observer.takeRecords()).toHaveLength(0)
    workspace.rerender(viewport({ ...initial, output: 'next line' }, registry))
    expect(tail.textContent).toBe('next line')
    expect(tail.firstChild).toBe(text)
    expect(observer.takeRecords()).toHaveLength(1)
    observer.disconnect()
    workspace.unmount()
    registry.disposeAll()
  })

  it('updates the transcript between renders and unsubscribes when its session changes', async () => {
    const registry = new TerminalSurfaceRegistry()
    const stop = vi.fn()
    const subscribe = vi.fn((_scope, accept: (text: string) => void) => {
      accept('received off screen')
      return stop
    })
    const view = render(viewport(running, registry, subscribe))
    await act(async () => {})
    const tail = view.container.querySelector('[data-terminal-output-tail]')!
    expect(tail.textContent).toBe('received off screen')
    subscribe.mock.calls[0]![1]('first frame')
    view.rerender(viewport({ ...running }, registry, subscribe))
    expect(tail.textContent).toBe('first frame')
    expect(subscribe).toHaveBeenCalledTimes(1)
    view.rerender(viewport(idle, registry, subscribe))
    expect(stop).toHaveBeenCalledOnce()
    expect(tail.textContent).toBe('')
    view.unmount()
    registry.disposeAll()
  })

  it('adopts the measured idle surface for the first run and retires it only on replacement', async () => {
    let nextView = 0
    const registry = new TerminalSurfaceRegistry(undefined, () => `view-${++nextView}`)
    const workspace = render(viewport(idle, registry))
    const first = vi.mocked(createTerminalXtermSurface).mock.results[0]!.value as TerminalSurface
    await act(async () => {})
    expect(first.restore).not.toHaveBeenCalled()
    workspace.rerender(viewport(running, registry))
    await waitFor(() => expect(first.restore).toHaveBeenCalledOnce())
    expect(createTerminalXtermSurface).toHaveBeenCalledOnce()
    expect(first.dispose).not.toHaveBeenCalled()
    expect(registry.getDiagnostics().surfaceCount).toBe(1)
    expect(workspace.container.querySelector('.terminal-viewport')).toHaveAttribute(
      'data-terminal-attached-session-id',
      identity.sessionId
    )

    workspace.rerender(
      viewport(
        {
          ...running,
          sessionId: 'replacement',
          runIdentity: { ...identity, sessionId: 'replacement', generation: 2 }
        },
        registry
      )
    )
    await waitFor(() => expect(first.dispose).toHaveBeenCalledOnce())
    expect(createTerminalXtermSurface).toHaveBeenCalledTimes(2)
    const second = vi.mocked(createTerminalXtermSurface).mock.results[1]!.value as TerminalSurface
    workspace.unmount()
    expect(second.dispose).toHaveBeenCalledOnce()
    expect(registry.getDiagnostics().surfaceCount).toBe(0)
    registry.disposeAll()
  })

  it('releases an unused measurement surface when the run already has a cached instance', async () => {
    const registry = new TerminalSurfaceRegistry()
    const cached = registry.create(identity, () => createTerminalXtermSurface('dark'))
    registry.release(cached.viewId, { retain: true })
    const workspace = render(viewport(idle, registry))
    const measured = vi.mocked(createTerminalXtermSurface).mock.results[1]!.value as TerminalSurface
    workspace.rerender(viewport(running, registry))
    await waitFor(() => expect(cached.surface.restore).toHaveBeenCalledOnce())
    expect(measured.dispose).toHaveBeenCalledOnce()
    workspace.unmount()
    registry.disposeAll()
  })

  it('keeps an ordinary terminal lease and its bound query writer across workspace mounts', async () => {
    const registry = new TerminalSurfaceRegistry()
    const writeTerminal = vi.fn(async () => undefined)
    const detachTerminalView = vi.fn(async () => undefined)
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: { writeTerminal, detachTerminalView }
    })
    try {
      const onInput = vi.fn()
      const first = render(
        <TerminalSurfaceRegistryProvider registry={registry}>
          <div inert>
            <TerminalRuntimeViewport
              blockName="Terminal"
              session={running}
              focusRequestId={0}
              onPrepared={vi.fn()}
              isInputDisabled
              onDimensionsChange={vi.fn()}
              onInput={onInput}
              onRestart={vi.fn()}
            />
          </div>
        </TerminalSurfaceRegistryProvider>
      )
      const surface = vi.mocked(createTerminalXtermSurface).mock.results[0]!
        .value as TerminalSurface
      await waitFor(() => expect(surface.restore).toHaveBeenCalledOnce())
      const reply = vi.mocked(surface.attach).mock.calls[0]![0].onInput
      reply('\x1b[4;9R')
      expect(writeTerminal).toHaveBeenCalledWith({
        input: '\x1b[4;9R',
        sessionId: identity.sessionId
      })
      expect(onInput).not.toHaveBeenCalled()
      surface.retain = vi.fn(() => true)
      first.unmount()
      reply('\x1b[4;9R')
      expect(writeTerminal).toHaveBeenCalledOnce()
      expect(surface.retain).toHaveBeenCalledOnce()
      vi.mocked(surface.retain).mock.calls[0]![0].onInput('\x1b[1;1R')
      expect(writeTerminal).toHaveBeenCalledWith({
        input: '\x1b[1;1R',
        sessionId: identity.sessionId
      })
      const second = render(viewport(running, registry))
      expect(surface.restore).toHaveBeenCalledOnce()
      expect(surface.attach).toHaveBeenLastCalledWith(expect.objectContaining({ resume: true }))
      expect(detachTerminalView).not.toHaveBeenCalled()
      second.unmount()
    } finally {
      registry.disposeAll()
      Reflect.deleteProperty(window, 'cleancode')
    }
  })

  it('does not replay unbound output or reset the measured grid before the authoritative snapshot', async () => {
    const registry = new TerminalSurfaceRegistry()
    const workspace = render(viewport({ ...idle, output: 'unbound output' }, registry))
    const first = vi.mocked(createTerminalXtermSurface).mock.results[0]!.value as TerminalSurface
    await act(async () => {})
    expect(first.restore).not.toHaveBeenCalled()
    workspace.rerender(viewport(running, registry))
    await waitFor(() => expect(first.restore).toHaveBeenCalledOnce())
    expect(createTerminalXtermSurface).toHaveBeenCalledOnce()
    expect(vi.mocked(first.restore).mock.calls[0]![0].identity.sessionId).toBe(identity.sessionId)
    workspace.unmount()
    registry.disposeAll()
  })

  it.each(['unmount', 'theme'] as const)('releases an unbound surface on %s', async (action) => {
    const registry = new TerminalSurfaceRegistry()
    const workspace = render(viewport(idle, registry))
    const first = vi.mocked(createTerminalXtermSurface).mock.results[0]!.value as TerminalSurface
    await act(async () => {})
    if (action === 'theme') {
      workspace.rerender(viewport({ ...running, terminalSourceTheme: 'light' }, registry))
      expect(createTerminalXtermSurface).toHaveBeenCalledTimes(2)
    }
    workspace.unmount()
    expect(first.dispose).toHaveBeenCalledOnce()
    registry.disposeAll()
  })
})
