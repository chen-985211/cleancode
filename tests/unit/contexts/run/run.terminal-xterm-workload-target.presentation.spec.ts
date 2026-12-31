import { createTerminalSnapshot } from '../../../fixtures/contexts/run/terminalSnapshot'
import { createTerminalXtermSurface } from '../../../../src/contexts/run/presentation/terminal-surface/terminalXtermSurface'

const xtermState = vi.hoisted(() => ({
  contextLoss: null as (() => void) | null,
  fitDimensions: [] as Array<{ readonly columns: number; readonly rows: number }>,
  render: null as ((event: { start: number; end: number }) => void) | null,
  terminals: [] as Array<{
    readonly buffer: { normal: { length: number } }
    readonly loadAddon: ReturnType<typeof vi.fn>
    readonly processOsc: (code: number, data: string) => boolean
    readonly write: ReturnType<typeof vi.fn>
  }>
}))

vi.mock('@xterm/xterm', () => ({
  Terminal: class FakeTerminal {
    private readonly oscHandlers = new Map<number, (data: string) => boolean>()
    private dataListener: ((data: string) => void) | null = null
    readonly attachCustomKeyEventHandler = vi.fn()
    readonly dispose = vi.fn()
    readonly focus = vi.fn()
    readonly getSelection = vi.fn(() => '')
    readonly hasSelection = vi.fn(() => false)
    readonly loadAddon = vi.fn((addon: { activate?(terminal: FakeTerminal): void }) =>
      addon.activate?.(this)
    )
    readonly modes = { bracketedPasteMode: false }
    readonly onData = vi.fn((listener: (data: string) => void) => {
      this.dataListener = listener
      return { dispose: vi.fn() }
    })
    readonly open = vi.fn((element: HTMLElement) => {
      const terminalElement = document.createElement('div')
      element.append(terminalElement)
      this.element = terminalElement
    })
    readonly options: Record<string, unknown>
    readonly parser = {
      registerOscHandler: vi.fn((code: number, handler: (data: string) => boolean) => {
        this.oscHandlers.set(code, handler)
        return { dispose: vi.fn() }
      })
    }
    readonly processOsc = (code: number, data: string): boolean => {
      const handled = this.oscHandlers.get(code)?.(data) ?? false
      if (!handled && data === '?') {
        this.dataListener?.(`\u001b]${code};rgb:ffff/ffff/ffff\u001b\\`)
      }
      return handled
    }
    readonly onRender = vi.fn((listener: (event: { start: number; end: number }) => void) => {
      xtermState.render = listener
      return {
        dispose: vi.fn(() => {
          xtermState.render = null
        })
      }
    })
    readonly blur = vi.fn()
    readonly scrollToBottom = vi.fn()
    readonly scrollToLine = vi.fn()
    readonly refresh = vi.fn()
    readonly registerLinkProvider = vi.fn(() => ({ dispose: vi.fn() }))
    readonly reset = vi.fn()
    readonly resize = vi.fn((columns: number, rows: number) => {
      this.cols = columns
      this.rows = rows
    })
    readonly unicode = { activeVersion: '6' }
    readonly write = vi.fn((_output: string, callback?: () => void) => callback?.())
    cols = 80
    element: HTMLElement | undefined
    rows = 24
    readonly buffer = {
      active: { getLine: vi.fn(), length: this.rows },
      normal: { length: this.rows }
    }

    constructor(options: Record<string, unknown>) {
      this.options = options
      xtermState.terminals.push(this)
    }
  }
}))

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class FakeFitAddon {
    private terminal: { resize(columns: number, rows: number): void } | null = null

    activate(terminal: { resize(columns: number, rows: number): void }): void {
      this.terminal = terminal
    }

    fit = vi.fn(() => {
      const dimensions = xtermState.fitDimensions.shift()
      if (dimensions) this.terminal?.resize(dimensions.columns, dimensions.rows)
    })
  }
}))
vi.mock('@xterm/addon-search', () => ({
  SearchAddon: class FakeSearchAddon {
    readonly clearDecorations = vi.fn()
    readonly findNext = vi.fn()
    readonly findPrevious = vi.fn()
    readonly onDidChangeResults = vi.fn(() => ({ dispose: vi.fn() }))
  }
}))
vi.mock('@xterm/addon-unicode11', () => ({ Unicode11Addon: class FakeUnicodeAddon {} }))
vi.mock('@xterm/addon-web-links', () => ({
  WebLinksAddon: class FakeWebLinksAddon {}
}))
vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: class FakeWebglAddon {
    readonly dispose = vi.fn()
    readonly onContextLoss = vi.fn((listener: () => void) => {
      xtermState.contextLoss = listener
      return { dispose: vi.fn() }
    })
    readonly setRasterScale = vi.fn()
  }
}))

describe('terminal xterm workload target', () => {
  beforeEach(() => {
    xtermState.contextLoss = null
    xtermState.fitDimensions = []
    xtermState.terminals = []
    globalThis.ResizeObserver = class FakeResizeObserver {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  })

  function makeAttachment(element: HTMLDivElement) {
    return {
      element,
      isResizeSuspended: false,
      onDimensionsChange: vi.fn(),
      onInput: vi.fn(),
      onOpenLink: vi.fn(),
      onOpenSearch: vi.fn(),
      onRestoreRequired: vi.fn(),
      onSearchResultsChange: vi.fn()
    }
  }

  it.each(['initialize', 'detach', 'dispose'])(
    'does not replay an Agent snapshot into the provisional DOM renderer before %s',
    async (action) => {
      const surface = createTerminalXtermSurface('dark')
      const element = document.createElement('div')
      document.body.append(element)
      surface.attach({ ...makeAttachment(element), restoreAfterRendererReady: true })
      const snapshot = {
        ...createTerminalSnapshot(),
        content: 'Agent output before the renderer is ready'
      }
      const pending = surface.restore(snapshot)
      const terminal = xtermState.terminals[0]!
      await Promise.resolve()
      expect(terminal.write).not.toHaveBeenCalled()
      if (action === 'initialize') {
        await surface.workloadTarget?.runInitialization?.()
        expect(await pending).toBe('ready')
        expect(terminal.write).toHaveBeenCalledExactlyOnceWith(
          snapshot.content,
          expect.any(Function)
        )
      } else {
        if (action === 'detach') surface.detach(element)
        else surface.dispose()
        expect(await pending).toBe('retry')
        expect(terminal.write).not.toHaveBeenCalled()
      }
      surface.dispose()
      element.remove()
    }
  )

  it('reattaches the measured terminal DOM without constructing or opening another xterm', () => {
    const surface = createTerminalXtermSurface('dark')
    const first = document.createElement('div')
    const second = document.createElement('div')
    document.body.append(first, second)
    const attachment = makeAttachment(first)
    surface.attach(attachment)
    const terminalElement = first.firstElementChild
    surface.detach(first)
    surface.attach({ ...attachment, element: second })
    expect(second.firstElementChild).toBe(terminalElement)
    expect(xtermState.terminals).toHaveLength(1)
    surface.detach(second)
    surface.dispose()
    first.remove()
    second.remove()
  })

  it('retains a connected terminal and resumes its stream without replay or an empty frame', async () => {
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback)
      return frames.length
    })
    const surface = createTerminalXtermSurface('dark')
    const element = document.createElement('div')
    const width = vi.spyOn(element, 'clientWidth', 'get').mockReturnValue(640)
    const height = vi.spyOn(element, 'clientHeight', 'get').mockReturnValue(360)
    const next = document.createElement('div')
    document.body.append(element, next)
    const attachment = makeAttachment(element)
    surface.attach(attachment)
    await surface.restore(createTerminalSnapshot())
    await surface.workloadTarget?.runInitialization?.()
    for (const callback of frames.splice(0)) callback(performance.now())
    xtermState.render?.({ start: 0, end: 23 })
    for (const callback of frames.splice(0)) callback(performance.now())
    const terminalElement = element.firstElementChild as HTMLElement
    const respond = vi.fn()
    width.mockClear()
    height.mockClear()
    expect(surface.retain?.({ onInput: respond, onRestoreRequired: vi.fn() })).toBe(true)
    expect(width).not.toHaveBeenCalled()
    expect(height).not.toHaveBeenCalled()
    expect(terminalElement.closest<HTMLElement>('[inert]')?.style.width).toBe('640px')
    expect(terminalElement.closest<HTMLElement>('[inert]')?.style.height).toBe('360px')
    element.remove()
    expect(terminalElement.isConnected).toBe(true)
    expect(terminalElement.closest('[inert]')).not.toBeNull()
    surface.write({ sequence: 1, data: 'background output' })
    await surface.workloadTarget?.drainOutput(null)
    xtermState.terminals[0]!.processOsc(12, '?')
    expect(respond).toHaveBeenCalledOnce()
    const writes = xtermState.terminals[0]!.write.mock.calls.length
    // The new host gets its final dimensions when the retained viewport returns.
    const measure = vi
      .spyOn(next, 'clientWidth', 'get')
      .mockImplementation(() => (next.contains(terminalElement) ? 480 : 0))
    vi.spyOn(next, 'clientHeight', 'get').mockReturnValue(300)
    surface.attach({ ...attachment, element: next, resume: true })
    expect(next.firstElementChild).toBe(terminalElement)
    // Sibling viewports can move in the same commit before any layout read.
    expect(measure).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(surface.rasterTarget?.getRasterCost(1)).toBe(480 * 300)
    expect(next.dataset.terminalContentReady).toBe('true')
    expect(terminalElement.style.opacity).toBe('')
    expect(xtermState.terminals[0]!.write).toHaveBeenCalledTimes(writes)
    expect(terminalElement.closest('[inert]')).toBeNull()

    // An interrupted return must never fit the outgoing view or notify its old writer.
    expect(surface.retain?.({ onInput: respond, onRestoreRequired: vi.fn() })).toBe(true)
    const onDimensionsChange = vi.fn()
    surface.attach({ ...attachment, element: next, resume: true, onDimensionsChange })
    surface.detach(next)
    await Promise.resolve()
    expect(onDimensionsChange).not.toHaveBeenCalled()
    surface.dispose()
    next.remove()
  })

  it('finishes a retained backlog on the inert host and hands off only a complete frame', async () => {
    const surface = createTerminalXtermSurface('dark')
    const attachment = makeAttachment(document.createElement('div'))
    surface.attach(attachment)
    await surface.restore(createTerminalSnapshot())
    await surface.workloadTarget?.runInitialization?.()
    expect(surface.retain?.({ onInput: vi.fn(), onRestoreRequired: vi.fn() })).toBe(true)
    surface.write({ sequence: 1, data: 'accepted' })
    const ready = vi.fn()
    const prepared = surface.prepareReturn!(new AbortController().signal)!.then(ready)
    // The shared scheduler owns even a small write, ahead of newer background output.
    expect(surface.workloadTarget!.getOutputPriority()).toBe('visible')
    expect(surface.getDiagnostics().pendingOutputBytes).toBe(8)
    await surface.workloadTarget!.drainOutput(2048)
    expect(surface.workloadTarget!.getOutputPriority()).toBe('hidden')
    xtermState.render?.({ start: 1, end: 23 })
    await Promise.resolve()
    expect(ready).not.toHaveBeenCalled()
    xtermState.render?.({ start: 0, end: 23 })
    await prepared
    surface.write({ sequence: 2, data: 'live' })
    surface.attach({ ...attachment, resume: true })
    expect(attachment.element.dataset.terminalContentReady).toBe('true')
    surface.dispose()
  })

  it('schedules a large return in bounded turns and gives up priority on abort', async () => {
    const surface = createTerminalXtermSurface('dark')
    surface.attach(makeAttachment(document.createElement('div')))
    await surface.restore(createTerminalSnapshot())
    const target = surface.workloadTarget!
    await target.runInitialization?.()
    expect(surface.retain?.({ onInput: vi.fn(), onRestoreRequired: vi.fn() })).toBe(true)
    const input = 'x'.repeat(1500)
    surface.write({ sequence: 1, data: input })
    surface.write({ sequence: 2, data: input })
    const lifetime = new AbortController()
    const prepared = surface.prepareReturn!(lifetime.signal)
    expect(prepared).toBeInstanceOf(Promise)
    expect(target.getOutputPriority()).toBe('visible')
    expect(surface.getDiagnostics().pendingOutputBytes).toBe(3000)
    await target.drainOutput(2048)
    expect(surface.getDiagnostics().pendingOutputBytes).toBe(1500)
    lifetime.abort()
    await prepared
    expect(target.getOutputPriority()).toBe('hidden')
    expect(surface.getDiagnostics().pendingOutputBytes).toBe(1500)
    surface.dispose()
  })

  it('keeps restored content concealed until the final renderer paints the fitted viewport', async () => {
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback)
      return frames.length
    })
    const surface = createTerminalXtermSurface('dark')
    const element = document.createElement('div')
    document.body.append(element)
    surface.attach(makeAttachment(element))
    expect((element.firstElementChild as HTMLElement).style.opacity).toBe('0')
    await surface.restore(createTerminalSnapshot())
    expect(element.dataset.terminalContentReady).toBe('false')
    await surface.workloadTarget?.runInitialization?.()
    for (const callback of frames.splice(0)) callback(performance.now())
    expect(element.dataset.terminalContentReady).toBe('false')
    xtermState.render?.({ start: 0, end: 23 })
    for (const callback of frames.splice(0)) callback(performance.now())
    expect(element.dataset.terminalContentReady).toBe('true')
    expect((element.firstElementChild as HTMLElement).style.opacity).toBe('')
    surface.dispose()
  })

  it('does not reveal a detached or newly restoring surface from an earlier render callback', async () => {
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback)
      return frames.length
    })
    const surface = createTerminalXtermSurface('dark')
    const element = document.createElement('div')
    document.body.append(element)
    surface.attach(makeAttachment(element))
    await surface.restore(createTerminalSnapshot())
    await surface.workloadTarget?.runInitialization?.()
    for (const callback of frames.splice(0)) callback(performance.now())
    xtermState.render?.({ start: 0, end: 23 })
    surface.detach(element)
    for (const callback of frames.splice(0)) callback(performance.now())
    expect(element.dataset.terminalContentReady).not.toBe('true')
    surface.dispose()
  })

  it('catches up to the restore watermark before revealing, without waiting for all future output', async () => {
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback)
      return frames.length
    })
    const surface = createTerminalXtermSurface('dark')
    const element = document.createElement('div')
    document.body.append(element)
    surface.attach(makeAttachment(element))
    surface.write({ sequence: 1, data: 'accepted during attach' })
    await surface.restore(createTerminalSnapshot())
    await surface.workloadTarget?.runInitialization?.()
    for (const callback of frames.splice(0)) callback(performance.now())
    xtermState.render?.({ start: 0, end: 23 })
    for (const callback of frames.splice(0)) callback(performance.now())
    expect(element.dataset.terminalContentReady).toBe('false')
    await surface.workloadTarget?.drainOutput(Number.POSITIVE_INFINITY)
    surface.write({ sequence: 2, data: 'future output' })
    xtermState.render?.({ start: 0, end: 23 })
    for (const callback of frames.splice(0)) callback(performance.now())
    expect(element.dataset.terminalContentReady).toBe('true')
    surface.dispose()
  })

  it('does not postpone an already painted first frame when further output keeps arriving', async () => {
    const frames = new Map<number, FrameRequestCallback>()
    let nextFrame = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.set(++nextFrame, callback)
      return nextFrame
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      frames.delete(id)
    })
    const flushFrames = () => {
      const pending = [...frames.values()]
      frames.clear()
      for (const callback of pending) callback(performance.now())
    }
    const surface = createTerminalXtermSurface('dark')
    const element = document.createElement('div')
    document.body.append(element)
    surface.attach(makeAttachment(element))
    await surface.restore(createTerminalSnapshot())
    await surface.workloadTarget?.runInitialization?.()
    flushFrames()
    xtermState.render?.({ start: 0, end: 23 })
    surface.write({ sequence: 1, data: 'future output' })
    await surface.workloadTarget?.drainOutput(null)
    flushFrames()
    expect(element.dataset.terminalContentReady).toBe('true')
    surface.dispose()
  })

  it('reconciles a changed authoritative screen even when output sequence and dimensions match', async () => {
    const surface = createTerminalXtermSurface('dark')
    await surface.restore(createTerminalSnapshot())
    xtermState.terminals[0]!.write.mockClear()
    await surface.restore({ ...createTerminalSnapshot(), content: 'screen changed by resize' })
    expect(xtermState.terminals[0]!.write).toHaveBeenCalledWith(
      'screen changed by resize',
      expect.any(Function)
    )
    surface.dispose()
  })

  it('keeps the parsed buffer on an unchanged authoritative snapshot after reuse', async () => {
    const surface = createTerminalXtermSurface('dark')
    await surface.restore(createTerminalSnapshot())
    const terminal = xtermState.terminals[0]!
    terminal.write.mockClear()
    await surface.restore(createTerminalSnapshot())
    expect(terminal.write).not.toHaveBeenCalled()
    await surface.restore({ ...createTerminalSnapshot(), sequence: 1, content: 'new output' })
    expect(terminal.write).toHaveBeenCalledWith('new output', expect.any(Function))
    surface.dispose()
  })

  it('charges the full normal buffer when the active screen only contains visible rows', () => {
    const surface = createTerminalXtermSurface('dark')
    const terminal = xtermState.terminals[0]!
    expect(surface.getDiagnostics().scrollbackCells).toBe(80 * 24)
    terminal.buffer.normal.length += 1000
    expect(surface.getDiagnostics().scrollbackCells).toBe(80 * 1024)
    surface.dispose()
  })

  it('coalesces ordered output and leaves WebGL activation to non-critical scheduling', async () => {
    const surface = createTerminalXtermSurface('dark')
    const element = document.createElement('div')
    document.body.append(element)
    surface.attach(makeAttachment(element))
    await surface.restore(createTerminalSnapshot())
    const terminal = xtermState.terminals[0]!

    expect(surface.workloadTarget?.hasPendingInitialization?.()).toBe(true)
    expect(element).toHaveAttribute('data-terminal-renderer-ready', 'false')

    surface.write({ sequence: 1, data: '\u001b[32m' })
    surface.write({ sequence: 2, data: '你好\u001b[0m' })
    await surface.workloadTarget?.drainOutput(Number.POSITIVE_INFINITY)

    expect(terminal.write.mock.calls.at(-1)?.[0]).toBe('\u001b[32m你好\u001b[0m')
    expect(surface.workloadTarget?.hasPendingOutput()).toBe(false)

    await surface.workloadTarget?.runInitialization?.()

    expect(element).toHaveAttribute('data-terminal-renderer-ready', 'true')
    surface.dispose()
  })

  it('notifies the scheduler only when drainable output availability changes', async () => {
    const surface = createTerminalXtermSurface('dark')
    await surface.restore(createTerminalSnapshot())
    const onPendingOutputChange = vi.fn()
    const unsubscribe = surface.workloadTarget?.onOutputPendingChange(onPendingOutputChange)

    surface.write({ sequence: 1, data: 'first' })
    surface.write({ sequence: 2, data: 'second' })

    expect(onPendingOutputChange).toHaveBeenCalledTimes(1)

    unsubscribe?.()
    surface.dispose()
  })

  it('checks the UTF-8 byte length of the queue head without consuming or skipping it', async () => {
    const surface = createTerminalXtermSurface('dark')
    await surface.restore(createTerminalSnapshot())
    const target = surface.workloadTarget!
    const data = '界'.repeat(2048)
    surface.write({ sequence: 1, data })
    surface.write({ sequence: 2, data: 'ok' })
    expect(target.hasPendingOutput(2048)).toBe(false)
    expect(target.hasPendingOutput(6144)).toBe(true)
    await target.drainOutput(null)
    expect(target.hasPendingOutput(2)).toBe(true)
    await target.drainOutput(2)
    expect(xtermState.terminals[0]!.write.mock.calls.slice(-2).map(([output]) => output)).toEqual([
      data,
      'ok'
    ])
    expect(target.hasPendingOutput()).toBe(false)
    surface.dispose()
  })

  it('reports output as settled only after xterm consumes the final queued write', async () => {
    const surface = createTerminalXtermSurface('dark')
    await surface.restore(createTerminalSnapshot())
    const terminal = xtermState.terminals[0]!
    const onOutputSettled = vi.fn()
    const unsubscribe = surface.onOutputSettled(onOutputSettled)
    let completeWrite: (() => void) | undefined
    terminal.write.mockImplementationOnce((_output: string, callback?: () => void) => {
      completeWrite = callback
    })

    surface.write({ sequence: 1, data: 'tail' })
    expect(surface.isOutputSettled()).toBe(false)
    const drain = surface.workloadTarget?.drainOutput(Number.POSITIVE_INFINITY)
    expect(surface.isOutputSettled()).toBe(false)

    completeWrite?.()
    await drain
    expect(surface.isOutputSettled()).toBe(true)
    expect(onOutputSettled).toHaveBeenCalledOnce()

    unsubscribe()
    surface.dispose()
  })

  it('consumes renderer OSC color queries without forwarding a second terminal response', () => {
    const onInput = vi.fn()
    const surface = createTerminalXtermSurface('light')
    const element = document.createElement('div')
    document.body.append(element)
    surface.attach({ ...makeAttachment(element), onInput })
    const terminal = xtermState.terminals[0]!

    expect(terminal.processOsc(10, '?')).toBe(true)
    expect(terminal.processOsc(11, '?')).toBe(true)
    expect(onInput).not.toHaveBeenCalled()
    expect(terminal.processOsc(10, 'rgb:ffff/ffff/ffff')).toBe(false)

    surface.dispose()
  })

  it('refits after deferred renderer initialization without waiting for a host resize', async () => {
    const animationFrames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      animationFrames.push(callback)
      return animationFrames.length
    })
    xtermState.fitDimensions.push({ columns: 80, rows: 24 }, { columns: 100, rows: 30 })
    const onDimensionsChange = vi.fn()
    const surface = createTerminalXtermSurface('dark')
    const element = document.createElement('div')
    document.body.append(element)

    surface.attach({ ...makeAttachment(element), onDimensionsChange })
    expect(onDimensionsChange).toHaveBeenLastCalledWith({ columns: 80, rows: 24 })
    onDimensionsChange.mockClear()

    await surface.workloadTarget?.runInitialization?.()
    for (const callback of animationFrames.splice(0)) callback(performance.now())

    expect(onDimensionsChange).toHaveBeenCalledTimes(1)
    expect(onDimensionsChange).toHaveBeenLastCalledWith({ columns: 100, rows: 30 })
    surface.dispose()
  })

  it('refits the DOM fallback before retaining and resuming the rendered viewport', async () => {
    const animationFrames = new Map<number, FrameRequestCallback>()
    let nextFrame = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      animationFrames.set(++nextFrame, callback)
      return nextFrame
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      animationFrames.delete(id)
    })
    const flushFrames = () => {
      const callbacks = [...animationFrames.values()]
      animationFrames.clear()
      for (const callback of callbacks) callback(performance.now())
    }
    const surface = createTerminalXtermSurface('dark')
    const element = document.createElement('div')
    const next = document.createElement('div')
    document.body.append(element, next)
    const onDimensionsChange = vi.fn()
    const attachment = {
      element,
      isResizeSuspended: false,
      onDimensionsChange,
      onInput: vi.fn(),
      onOpenLink: vi.fn(),
      onOpenSearch: vi.fn(),
      onRestoreRequired: vi.fn(),
      onSearchResultsChange: vi.fn()
    }
    surface.attach(attachment)
    await surface.restore(createTerminalSnapshot())
    await surface.workloadTarget?.runInitialization?.()
    flushFrames()
    xtermState.render?.({ start: 0, end: 23 })
    flushFrames()
    expect(element.dataset.terminalContentReady).toBe('true')
    onDimensionsChange.mockClear()

    xtermState.fitDimensions.push({ columns: 78, rows: 24 })
    xtermState.contextLoss?.()
    expect(element.dataset.terminalRenderer).toBe('dom')
    flushFrames()

    expect(onDimensionsChange).toHaveBeenCalledExactlyOnceWith({ columns: 78, rows: 24 })
    expect(element.dataset.terminalContentReady).toBe('false')
    xtermState.render?.({ start: 0, end: 23 })
    flushFrames()
    expect(element.dataset.terminalContentReady).toBe('true')
    const terminalElement = element.firstElementChild as HTMLElement
    const writes = xtermState.terminals[0]!.write.mock.calls.length
    expect(surface.retain?.({ onInput: vi.fn(), onRestoreRequired: vi.fn() })).toBe(true)
    surface.attach({ ...attachment, element: next, resume: true })

    expect(next.firstElementChild).toBe(terminalElement)
    expect(next.dataset.terminalContentReady).toBe('true')
    expect(terminalElement.style.opacity).toBe('')
    expect(xtermState.terminals[0]!.write).toHaveBeenCalledTimes(writes)
    surface.dispose()
    element.remove()
    next.remove()
  })

  it.each(['detach', 'dispose'] as const)(
    'cancels a pending renderer fallback refit on %s',
    async (release) => {
      const animationFrames = new Map<number, FrameRequestCallback>()
      let nextFrame = 0
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        animationFrames.set(++nextFrame, callback)
        return nextFrame
      })
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
        animationFrames.delete(id)
      })
      const flushFrames = () => {
        const callbacks = [...animationFrames.values()]
        animationFrames.clear()
        for (const callback of callbacks) callback(performance.now())
      }
      const surface = createTerminalXtermSurface('dark')
      const element = document.createElement('div')
      document.body.append(element)
      const onDimensionsChange = vi.fn()
      surface.attach({ ...makeAttachment(element), onDimensionsChange })
      await surface.workloadTarget?.runInitialization?.()
      flushFrames()
      onDimensionsChange.mockClear()

      xtermState.fitDimensions.push({ columns: 78, rows: 24 })
      xtermState.contextLoss?.()
      if (release === 'detach') surface.detach(element)
      else surface.dispose()
      flushFrames()
      flushFrames()

      expect(onDimensionsChange).not.toHaveBeenCalled()
      surface.dispose()
      element.remove()
    }
  )

  it('does not schedule a deferred renderer refit after the surface detaches', async () => {
    const animationFrames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      animationFrames.push(callback)
      return animationFrames.length
    })
    const onDimensionsChange = vi.fn()
    const surface = createTerminalXtermSurface('dark')
    const element = document.createElement('div')
    document.body.append(element)
    surface.attach({ ...makeAttachment(element), onDimensionsChange })
    onDimensionsChange.mockClear()

    const initialization = surface.workloadTarget?.runInitialization?.()
    surface.detach(element)
    await initialization

    expect(animationFrames).toHaveLength(0)
    expect(onDimensionsChange).not.toHaveBeenCalled()
    surface.dispose()
  })
})
