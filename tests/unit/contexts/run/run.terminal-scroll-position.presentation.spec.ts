import type { Terminal } from '@xterm/xterm'
import { TerminalSurfacePresentation } from '../../../../src/contexts/run/presentation/terminal-surface/terminalSurfacePresentation'

function mount(top: number, baseY: number, bookmark: { topLine?: number }, dropped = 0) {
  const terminal = {
    buffer: {
      active: {
        type: 'normal',
        baseY,
        viewportY: top,
        getLine: (i: number) => ({
          translateToString: () => ((i + dropped) % 2 ? 'status' : `message ${i + dropped}`)
        })
      }
    },
    cols: 82,
    rows: 20,
    onRender: vi.fn<Terminal['onRender']>(() => ({ dispose: vi.fn() })),
    refresh: vi.fn(),
    scrollToBottom: vi.fn(),
    scrollToLine: vi.fn()
  }
  const presentation = new TerminalSurfacePresentation(terminal as unknown as Terminal)
  presentation.attach(document.createElement('div'), true, bookmark)
  presentation.present(() => true)
  const render = terminal.onRender.mock.calls[0]![0]
  render({ start: 0, end: 19 })
  return { terminal, presentation }
}

it('keeps the same reading line after eviction with new output appended below', () => {
  const bookmark = {}
  const first = mount(15, 40, bookmark)
  first.presentation.detach(true)
  expect(bookmark).toMatchObject({ topLine: 15 })
  const second = mount(60, 60, bookmark)
  second.presentation.restoreScroll(null)
  expect(second.terminal.scrollToLine).toHaveBeenCalledWith(15)
  second.presentation.detach(true)
  expect(bookmark).toEqual({})
})

it('carries only the last viewport size and signals a complete frame once, never a partial paint', () => {
  const bookmark = {}
  const { terminal, presentation } = mount(40, 40, bookmark)
  presentation.detach(true, { width: 601, height: 352 })
  expect(bookmark).toEqual({ viewport: { width: 601, height: 352 } })
  const painted = vi.fn()
  presentation.conceal()
  presentation.attach(document.createElement('div'), true, bookmark, painted)
  presentation.present(() => true)
  const draw = terminal.onRender.mock.calls.at(-1)![0]
  draw({ start: 0, end: 9 })
  expect(painted).not.toHaveBeenCalled()
  draw({ start: 0, end: 19 })
  expect(painted).toHaveBeenCalledOnce()
})

it('relocates a repeated heading when background output has trimmed the top of scrollback', () => {
  const bookmark = {}
  mount(911, 1000, bookmark).presentation.detach(true)
  expect(JSON.stringify(bookmark)).not.toMatch(/status|message/)
  const second = mount(1000, 1000, bookmark, 34)
  second.presentation.restoreScroll(null)
  expect(second.terminal.scrollToLine).toHaveBeenCalledWith(877)
})

it('keeps measured image geometry on a refit without replacing a completed reading position', () => {
  const bookmark = {}
  const preview = {
    bufferType: 'normal' as const,
    sizes: new Map([[8, { naturalWidth: 400, naturalHeight: 200 }]]),
    manualOffset: 12
  }
  const first = mount(0, 0, bookmark)
  first.presentation.conceal()
  first.presentation.detach(true, undefined, preview)
  expect(bookmark).toEqual({ previews: preview })
  const next = mount(0, 0, bookmark)
  next.presentation.detach(true, undefined, { ...preview, manualOffset: 24 })
  const interrupted = mount(0, 0, bookmark)
  interrupted.presentation.conceal()
  interrupted.presentation.detach(true, undefined, preview)
  expect(bookmark).toMatchObject({ previews: { manualOffset: 24 } })
  mount(0, 0, bookmark).presentation.detach(true)
  expect(bookmark).toEqual({})
})

it('clamps a short history, ignores alternate screens and follows the tail at the bottom', () => {
  const { terminal, presentation } = mount(10, 10, { topLine: 85 })
  presentation.restoreScroll(null)
  expect(terminal.scrollToLine).toHaveBeenCalledWith(10)
  terminal.buffer.active.type = 'alternate'
  presentation.restoreScroll(null)
  expect(terminal.scrollToBottom).toHaveBeenCalledOnce()
  const tail = mount(10, 10, {})
  tail.presentation.restoreScroll(null)
  expect(tail.terminal.scrollToBottom).toHaveBeenCalledOnce()
})

it('keeps the painted watermark only for a synchronous staged handoff', async () => {
  const { terminal, presentation } = mount(40, 40, {})
  for (const immediate of [true, false]) {
    presentation.conceal()
    presentation.attach(document.createElement('div'), true, {}, vi.fn())
    presentation.present(() => true)
    terminal.onRender.mock.calls.at(-1)![0]({ start: 0, end: 19 })
    presentation.detach(true)
    if (!immediate) await Promise.resolve()
    expect(presentation.prepared).toBe(immediate)
    presentation.attach(document.createElement('div'), true)
    expect(presentation.prepared).toBe(false)
    presentation.detach(true)
  }
})
