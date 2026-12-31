import { act, fireEvent, render, waitFor } from '@testing-library/react'

import { setInputPreference } from '../../../../src/contexts/run/presentation/terminal-surface/inputPreferences'
import { TerminalRuntimeViewport } from '../../../../src/contexts/run/presentation/components/TerminalRuntimeViewport'
import { TerminalSurfaceRegistryProvider } from '../../../../src/contexts/run/presentation/components/TerminalSurfaceRegistryProvider'
import { TerminalSurfaceRegistry } from '../../../../src/contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'

interface FakeSearchAddon {
  readonly clearDecorations: ReturnType<typeof vi.fn>
  readonly findNext: ReturnType<typeof vi.fn>
  readonly findPrevious: ReturnType<typeof vi.fn>
  emit(resultIndex: number, resultCount: number): void
}

interface FakeWebLinksAddon {
  trigger(event: MouseEvent, target: string): void
}

interface FakeTerminal {
  selectText(text: string): void
  buffer: { active: { getLine(index: number): FakeBufferLine | undefined } }
  customKeyEventHandler: ((event: KeyboardEvent) => boolean) | null
  focus: ReturnType<typeof vi.fn>
  linkProvider: { provideLinks(line: number, callback: (links: unknown[]) => void): void } | null
  options: {
    linkHandler?: {
      activate(event: MouseEvent, target: string): void
    }
  }
  parser: { registerOscHandler(code: number, handler: (data: string) => boolean): unknown }
}

interface FakeBufferLine {
  readonly length: number
  getCell(index: number): { getChars(): string; getWidth(): number } | undefined
  translateToString(): string
}

const phaseTwoMockState = vi.hoisted(() => ({
  searchAddons: [] as FakeSearchAddon[],
  terminals: [] as FakeTerminal[],
  webLinksAddons: [] as FakeWebLinksAddon[]
}))

vi.mock('@xterm/xterm', () => ({
  Terminal: class implements FakeTerminal {
    cols = 80
    rows = 24
    options: Record<string, unknown>
    unicode = { activeVersion: '6' }
    modes = { bracketedPasteMode: false }
    private readonly activeBuffer = { getLine: vi.fn<(_: number) => FakeBufferLine | undefined>() }
    get buffer() {
      return { active: this.activeBuffer, normal: { length: this.rows } }
    }
    element: HTMLElement | undefined
    customKeyEventHandler: ((event: KeyboardEvent) => boolean) | null = null
    linkProvider: {
      provideLinks(line: number, callback: (links: unknown[]) => void): void
    } | null = null
    readonly onRender = vi.fn(() => ({ dispose: vi.fn() }))
    readonly blur = vi.fn()
    readonly scrollToBottom = vi.fn()
    readonly scrollToLine = vi.fn()
    readonly focus = vi.fn()
    readonly parser = {
      registerOscHandler: vi.fn(() => ({ dispose: vi.fn() }))
    }

    constructor(options: Record<string, unknown>) {
      this.options = options
      phaseTwoMockState.terminals.push(this)
    }

    loadAddon(addon: { activate?(terminal: FakeTerminal): void }): void {
      addon.activate?.(this)
    }

    registerLinkProvider(provider: NonNullable<FakeTerminal['linkProvider']>) {
      this.linkProvider = provider
      return { dispose: vi.fn() }
    }

    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean): void {
      this.customKeyEventHandler = handler
    }

    open(element: HTMLElement): void {
      const terminalElement = document.createElement('div')
      terminalElement.append(document.createElement('textarea'))
      element.append(terminalElement)
      this.element = terminalElement
    }

    onData() {
      return { dispose: vi.fn() }
    }

    private selection = ''
    private listener?: () => void
    onSelectionChange(listener: () => void) {
      this.listener = listener
      return {
        dispose: () => {
          this.listener = undefined
        }
      }
    }
    selectText(text: string) {
      this.selection = text
      this.listener?.()
    }
    clearSelection() {
      this.selectText('')
    }
    hasSelection(): boolean {
      return Boolean(this.selection)
    }

    getSelection(): string {
      return this.selection
    }

    write(_output: string, callback?: () => void): void {
      callback?.()
    }

    reset(): void {}
    resize(columns: number, rows: number): void {
      this.cols = columns
      this.rows = rows
    }
    refresh(): void {}
    dispose(): void {}
  }
}))

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit(): void {}
  }
}))
vi.mock('@xterm/addon-unicode11', () => ({ Unicode11Addon: class {} }))
vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: class {
    onContextLoss() {
      return { dispose: vi.fn() }
    }
    dispose(): void {}
  }
}))
vi.mock('@xterm/addon-search', () => ({
  SearchAddon: class implements FakeSearchAddon {
    private listener: (result: { resultIndex: number; resultCount: number }) => void = () =>
      undefined
    readonly clearDecorations = vi.fn()
    readonly findNext = vi.fn()
    readonly findPrevious = vi.fn()

    constructor() {
      phaseTwoMockState.searchAddons.push(this)
    }

    onDidChangeResults(listener: typeof this.listener) {
      this.listener = listener
      return { dispose: vi.fn() }
    }

    emit(resultIndex: number, resultCount: number): void {
      this.listener({ resultIndex, resultCount })
    }
  }
}))
vi.mock('@xterm/addon-web-links', () => ({
  WebLinksAddon: class implements FakeWebLinksAddon {
    constructor(private readonly handler: (event: MouseEvent, target: string) => void) {
      phaseTwoMockState.webLinksAddons.push(this)
    }
    trigger(event: MouseEvent, target: string): void {
      this.handler(event, target)
    }
  }
}))

describe('terminal viewport daily interactions', () => {
  let attachTerminalView: ReturnType<typeof vi.fn>
  let originalUserAgent: string
  let openTerminalLink: ReturnType<typeof vi.fn>

  beforeEach(() => {
    originalUserAgent = navigator.userAgent
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'cleancode desktop renderer'
    })
    phaseTwoMockState.searchAddons = []
    phaseTwoMockState.terminals = []
    phaseTwoMockState.webLinksAddons = []
    attachTerminalView = vi.fn(async (command) => snapshot(command.viewId))
    openTerminalLink = vi.fn(async () => ({ kind: 'external', target: 'https://example.com/' }))
    Object.defineProperty(window, 'cleancode', {
      configurable: true,
      value: {
        attachTerminalView,
        detachTerminalView: vi.fn(async () => undefined),
        getPathForFile: vi.fn(() => ''),
        openTerminalLink
      }
    })
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as typeof ResizeObserver
  })

  afterEach(() => {
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: originalUserAgent
    })
    Reflect.deleteProperty(window, 'cleancode')
    vi.restoreAllMocks()
  })

  it('searches incrementally, navigates matches, and restores focus without stealing IME keys', async () => {
    const workspace = renderViewport()
    const terminal = await installedTerminal()
    const handler = terminal.customKeyEventHandler
    const composing = new KeyboardEvent('keydown', { key: 'f', metaKey: true })
    Object.defineProperty(composing, 'isComposing', { value: true })
    expect(handler?.(composing)).toBe(true)

    act(() => {
      expect(
        handler?.(new KeyboardEvent('keydown', { cancelable: true, key: 'f', metaKey: true }))
      ).toBe(false)
    })
    const input = await workspace.findByRole('searchbox', { name: '搜索终端输出' })
    const search = phaseTwoMockState.searchAddons[0]
    fireEvent.change(input, { target: { value: 'error' } })
    expect(search?.findNext).toHaveBeenLastCalledWith(
      'error',
      expect.objectContaining({ incremental: true })
    )
    act(() => search?.emit(0, 3))
    expect(workspace.getByText('1 / 3')).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(search?.findPrevious).toHaveBeenCalledWith('error', expect.any(Object))
    terminal.focus.mockClear()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(terminal.focus).toHaveBeenCalledTimes(1)
  })

  it('requires an explicit modifier before forwarding a recognized link', async () => {
    renderViewport()
    await installedTerminal()
    const links = phaseTwoMockState.webLinksAddons[0]
    links?.trigger(new MouseEvent('click'), 'https://example.com/')
    expect(openTerminalLink).not.toHaveBeenCalled()
    links?.trigger(new MouseEvent('click', { metaKey: true }), 'https://example.com/')
    await waitFor(() => expect(openTerminalLink).toHaveBeenCalledTimes(1))
    expect(openTerminalLink).toHaveBeenCalledWith(
      expect.objectContaining({ rawTarget: 'https://example.com/', viewId: expect.any(String) })
    )
  })

  it('opens an explicit OSC 8 link without requiring a modifier', async () => {
    renderViewport()
    const terminal = await installedTerminal()
    const linkHandler = terminal.options.linkHandler

    expect(linkHandler).toBeDefined()
    linkHandler?.activate(new MouseEvent('click'), 'https://example.com/osc-8')
    await waitFor(() => expect(openTerminalLink).toHaveBeenCalledTimes(1))
    expect(openTerminalLink).toHaveBeenCalledWith(
      expect.objectContaining({
        rawTarget: 'https://example.com/osc-8',
        viewId: expect.any(String)
      })
    )
  })

  it('reports when asynchronous renderer activation has settled', async () => {
    const workspace = renderViewport()

    await installedTerminal()

    await waitFor(() =>
      expect(workspace.container.querySelector('.terminal-viewport')).toHaveAttribute(
        'data-terminal-renderer-ready',
        'true'
      )
    )
  })

  it('copies manual selections but not search hits or automatic search refreshes', async () => {
    const view = renderViewport()
    const terminal = await installedTerminal()
    const search = phaseTwoMockState.searchAddons[0]!
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    setInputPreference({ copy: true })
    vi.useFakeTimers()
    try {
      act(() => {
        terminal.customKeyEventHandler?.(new KeyboardEvent('keydown', { key: 'f', metaKey: true }))
      })
      const input = view.getByRole('searchbox')
      const match = () => {
        terminal.selectText('match')
        search.emit(0, 1)
      }
      search.findNext.mockImplementation(match)
      search.findPrevious.mockImplementation(match)
      fireEvent.change(input, { target: { value: 'match' } })
      act(() => {
        vi.advanceTimersByTime(150)
      })
      fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
      act(() => {
        vi.advanceTimersByTime(150)
      })
      act(match)
      act(() => {
        vi.advanceTimersByTime(150)
      })
      expect(writeText).not.toHaveBeenCalled()
      terminal.selectText('manual')
      act(() => {
        vi.advanceTimersByTime(150)
      })
      expect(writeText).toHaveBeenCalledExactlyOnceWith('manual')
    } finally {
      vi.useRealTimers()
      setInputPreference({ copy: false })
      Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it.each(['keyboard', 'context menu'])(
    'confirms and quotes files before text via %s',
    async (entry) => {
      const onPaste = vi.fn(async () => undefined)
      const view = renderViewport(onPaste)
      await installedTerminal()
      const target = view.container.querySelector('textarea')!
      const file = new File(['data'], 'file name.txt', { type: 'text/plain' })
      const paste = () =>
        fireEvent.paste(target, {
          clipboardData: {
            files: [file],
            getData: () => 'plain text'
          }
        })
      Object.assign(window.cleancode!, {
        getPathForFile: () => '/folder/file name.txt',
        requestTerminalPaste: async () => {
          paste()
        }
      })
      setInputPreference({ paste: true, confirm: false })
      try {
        if (entry === 'keyboard') paste()
        else fireEvent.contextMenu(target)
        expect(view.getByRole('alertdialog')).toHaveTextContent('文件')
        expect(onPaste).not.toHaveBeenCalled()
        fireEvent.click(view.getByRole('button', { name: '继续粘贴' }))
        await waitFor(() =>
          expect(onPaste).toHaveBeenCalledExactlyOnceWith("'/folder/file name.txt'")
        )
      } finally {
        setInputPreference({ paste: false, confirm: true })
      }
    }
  )

  it('blocks a delayed context paste after focus moves to another control', async () => {
    const view = renderViewport()
    await installedTerminal()
    const other = document.createElement('textarea')
    document.body.append(other)
    const receive = vi.fn()
    other.onpaste = receive
    const request = vi.fn(async () => {
      other.focus()
      fireEvent.paste(other, { clipboardData: { files: [], getData: () => 'unexpected' } })
    })
    Object.assign(window.cleancode!, { requestTerminalPaste: request })
    setInputPreference({ paste: true })
    try {
      fireEvent.contextMenu(view.container.querySelector('textarea')!)
      expect(request).toHaveBeenCalledOnce()
      expect(receive).not.toHaveBeenCalled()
    } finally {
      other.remove()
      setInputPreference({ paste: false })
    }
  })

  it('confirms risky text and file paths while refusing image bytes', async () => {
    const onPaste = vi.fn(async () => undefined)
    const workspace = renderViewport(onPaste)
    const terminal = await installedTerminal()
    terminal.focus.mockClear()
    const shell = workspace.container.querySelector<HTMLElement>('.terminal-output-shell')!

    fireEvent.paste(shell, { clipboardData: { files: [], getData: () => 'first\nsecond' } })
    expect(await workspace.findByRole('alertdialog')).toHaveTextContent('多行')
    expect(onPaste).not.toHaveBeenCalled()
    fireEvent.click(workspace.getByRole('button', { name: '取消' }))
    expect(terminal.focus).toHaveBeenCalledTimes(1)
    expect(onPaste).not.toHaveBeenCalled()
    fireEvent.paste(shell, { clipboardData: { files: [], getData: () => 'first\nsecond' } })
    fireEvent.click(workspace.getByRole('button', { name: '继续粘贴' }))
    await waitFor(() => expect(onPaste).toHaveBeenCalledWith('first\rsecond'))
    expect(terminal.focus).toHaveBeenCalledTimes(2)
    onPaste.mockClear()
    fireEvent.paste(shell, { clipboardData: { files: [], getData: () => 'unsafe\u001b[2J' } })
    expect(await workspace.findByRole('alertdialog')).toBeInTheDocument()
    expect(onPaste).not.toHaveBeenCalled()

    fireEvent.click(workspace.getByRole('button', { name: '继续粘贴' }))
    await waitFor(() => expect(onPaste).toHaveBeenCalledWith('unsafe\u001b[2J'))
    const image = new File(['bytes'], 'shot.png', { type: 'image/png' })
    fireEvent.paste(shell, { clipboardData: { files: [image], getData: () => '' } })
    expect(await workspace.findByRole('status')).toHaveTextContent('终端不接受图片数据')
  })

  it('offers to restart with an empty terminal session after terminal restoration fails', async () => {
    const onRestart = vi.fn()
    attachTerminalView
      .mockRejectedValueOnce(new Error('Unexpected attachment failure.'))
      .mockImplementation(async (command) => snapshot(command.viewId))
    const workspace = renderViewport(undefined, undefined, onRestart)

    expect(await workspace.findByRole('alert')).toHaveTextContent('终端显示暂时不可用')
    const restartButton = workspace.getByRole('button', { name: '重开空终端会话' })
    expect(restartButton).toHaveClass('terminal-restore-failure')
    expect(restartButton).toHaveTextContent('终端显示暂时不可用')
    fireEvent.click(workspace.getByText('终端显示暂时不可用'))

    expect(onRestart).toHaveBeenCalledOnce()
    expect(attachTerminalView).toHaveBeenCalledOnce()
  })

  it('reports a stale identity without retrying the same terminal view', async () => {
    const onViewIdentityStale = vi.fn()
    attachTerminalView.mockRejectedValue(
      Object.assign(new Error('Terminal view no longer matches the current runtime scope.'), {
        code: 'RUN_SCOPE_STALE',
        isExpected: true
      })
    )
    const workspace = renderViewport(undefined, onViewIdentityStale)

    await waitFor(() =>
      expect(onViewIdentityStale).toHaveBeenCalledWith(runningState().runIdentity)
    )
    expect(attachTerminalView).toHaveBeenCalledOnce()
    expect(await workspace.findByRole('alert')).toHaveTextContent('终端显示暂时不可用')
  })
})

function renderViewport(
  onPaste = vi.fn(async () => undefined),
  onViewIdentityStale = vi.fn(),
  onRestart = vi.fn()
) {
  return render(
    <TerminalSurfaceRegistryProvider registry={new TerminalSurfaceRegistry()}>
      <TerminalRuntimeViewport
        blockName="Terminal 1"
        session={runningState()}
        focusRequestId={0}
        onViewIdentityStale={onViewIdentityStale}
        onRestart={onRestart}
        onDimensionsChange={vi.fn()}
        onInput={vi.fn()}
        onPaste={onPaste}
      />
    </TerminalSurfaceRegistryProvider>
  )
}

async function installedTerminal(): Promise<FakeTerminal> {
  await waitFor(() => expect(phaseTwoMockState.terminals).toHaveLength(1))
  return phaseTwoMockState.terminals[0]!
}

function runningState() {
  return {
    sessionId: 'session-1',
    status: 'running' as const,
    output: '',
    runIdentity: {
      projectId: 'project-1',
      workspaceId: 'main',
      blockId: 'terminal-1',
      sessionId: 'session-1',
      runId: 'run-1',
      generation: 1
    }
  }
}

function snapshot(viewId: string) {
  return {
    identity: {
      ...runningState().runIdentity,
      projectDirectory: '/work/app',
      workspaceDirectory: '/work/app',
      gitBranch: 'main'
    },
    sequence: 0,
    scrollbackRows: 1000,
    unicodeVersion: '11' as const,
    restoreMarker: { viewId, sequence: 0 },
    content: '',
    transcript: '',
    dimensions: { columns: 80, rows: 24 },
    title: '',
    workingDirectory: '/work/app',
    modes: {
      applicationCursorKeysMode: false,
      applicationKeypadMode: false,
      bracketedPasteMode: false,
      insertMode: false,
      mouseTrackingMode: 'none' as const,
      originMode: false,
      reverseWraparoundMode: false,
      sendFocusMode: false,
      synchronizedOutputMode: false,
      wraparoundMode: true
    }
  }
}
