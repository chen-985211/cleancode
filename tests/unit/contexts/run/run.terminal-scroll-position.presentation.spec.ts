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

it('relocates a repeated heading when background output has trimmed the top of scrollback', () => {
  const bookmark = {}
  mount(911, 1000, bookmark).presentation.detach(true)
  expect(JSON.stringify(bookmark)).not.toMatch(/status|message/)
  const second = mount(1000, 1000, bookmark, 34)
  second.presentation.restoreScroll(null)
  expect(second.terminal.scrollToLine).toHaveBeenCalledWith(877)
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
