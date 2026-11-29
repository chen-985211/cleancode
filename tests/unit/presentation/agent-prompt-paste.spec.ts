import { posix } from 'node:path'
import { pasteAgentPrompt } from '../../../src/presentation/app-shell/coordinators/agentPromptPaste'

const begin = '\x1b[200~'
const end = '\x1b[201~'

function draft(text: string, ...imagePaths: string[]) {
  return { text, imagePaths, imageReferenceHeading: '参考图片' }
}

function promptSurface() {
  const listeners = new Set<() => void>()
  let prefix = 'existing '
  return {
    isBracketedPasteMode: () => true,
    getTextBeforeCursor: (length = 128) => prefix.slice(-length),
    onOutputSettled(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    paint(text: string) {
      prefix = text
      for (const listener of listeners) listener()
    },
    listeners
  }
}

describe('native Agent image input', () => {
  it.each(['[Image #n]', '[Image n]'] as const)(
    'waits for each %s at the caret before sending once',
    async (label) => {
      const surface = promptSurface()
      const signal = new AbortController().signal
      const writes: string[] = []
      const write = async (input: string) => {
        writes.push(input)
      }
      const result = pasteAgentPrompt(draft('任务\n备注', '/a b/1.png', '/2.gif'), {
        surface,
        signal,
        imagePasteLabel: label,
        write,
        submit: true
      })
      await vi.waitFor(() => expect(surface.listeners.size).toBe(1))
      expect(writes.join('')).toContain(begin + "'/a b/1.png'" + end)
      expect(writes.join('')).not.toContain('/2.gif')
      surface.paint('existing ' + label.replace('n', '1') + ' ')
      await vi.waitFor(() => expect(writes.join('')).toContain(begin + "'/2.gif'" + end))
      expect(writes.at(-1)).not.toBe('\r')
      surface.paint(label.replace('n', '2') + ' ')
      await result
      expect(writes).toContain('\r任务\r备注')
      expect(writes.filter((input) => input === '\r')).toEqual(['\r'])
      expect(surface.listeners.size).toBe(0)
    }
  )

  describe.each(['undeclared', 'plain input', 'no caret reader'])('%s', (mode) => {
    it.each([false, true])(
      'delivers the complete to-do with paths when submit is %s',
      async (submit) => {
        const view = promptSurface()
        const bracketed = mode !== 'plain input'
        const paths = ['/folder/截图 $& 1.png', "C:\\My Docs\\it's 2.gif"]
        const write = vi.fn<(input: string) => Promise<void>>().mockResolvedValue(undefined)
        await pasteAgentPrompt(draft('任务\n备注\nhttps://example.org', ...paths), {
          surface: {
            ...view,
            getTextBeforeCursor: mode === 'no caret reader' ? undefined : view.getTextBeforeCursor,
            isBracketedPasteMode: () => bracketed
          },
          signal: new AbortController().signal,
          imagePasteLabel: mode === 'undeclared' ? undefined : '[Image #n]',
          write,
          submit
        })
        const body = ['任务', '备注', 'https://example.org', '参考图片', ...paths].join(
          bracketed ? '\r' : ' '
        )
        expect(write.mock.calls.flat().join('')).toBe(
          (bracketed ? begin + body + end : body) + (submit ? '\r' : '')
        )
        expect(view.listeners.size).toBe(0)
      }
    )
  })

  it.each([
    { text: '', paths: ['/only.png'], body: '参考图片\r/only.png' },
    { text: 'https://example.org', paths: [], body: 'https://example.org' }
  ])('keeps an image-only or link-only draft editable', async ({ text, paths, body }) => {
    const write = vi.fn<(input: string) => Promise<void>>().mockResolvedValue(undefined)
    await pasteAgentPrompt(draft(text, ...paths), {
      surface: promptSurface(),
      signal: new AbortController().signal,
      write,
      submit: false
    })
    expect(write.mock.calls.flat().join('')).toBe(begin + body + end)
  })

  it('never submits when the CLI echoes a raw path or the view goes away', async () => {
    const surface = promptSurface()
    const lifetime = new AbortController()
    const write = vi.fn(async () => {})
    const result = pasteAgentPrompt(draft('', '/screenshot.png'), {
      surface,
      signal: lifetime.signal,
      imagePasteLabel: '[Image #n]',
      write,
      submit: true
    })
    await vi.waitFor(() => expect(surface.listeners.size).toBe(1))
    surface.paint("'/screenshot.png'")
    lifetime.abort()
    await expect(result).rejects.toThrow()
    expect(write).not.toHaveBeenCalledWith('\r')
    expect(surface.listeners.size).toBe(0)
  })

  it.each(['unchanged marker', 'echoed path', 'different path with matching suffix'])(
    'falls back once after a partial paste and %s',
    async (feedback) => {
      vi.useFakeTimers()
      try {
        const surface = promptSurface()
        const longPath = posix.join('/', ...Array<string>(16).fill('image folder'), 'second.png')
        const write = vi.fn<(input: string) => Promise<void>>().mockResolvedValue(undefined)
        const result = pasteAgentPrompt(draft('任务', '/first.png', longPath, '/last.png'), {
          surface,
          signal: new AbortController().signal,
          imagePasteLabel: '[Image #n]',
          write,
          submit: true
        })
        await vi.advanceTimersByTimeAsync(0)
        surface.paint('[Image #1] ')
        await vi.advanceTimersByTimeAsync(0)
        if (feedback === 'echoed path') surface.paint("[Image #1] '" + longPath + "' ")
        if (feedback === 'different path with matching suffix')
          surface.paint('other: ' + posix.join('/archive', longPath))
        expect(surface.listeners.size).toBe(1)
        await vi.runAllTimersAsync()
        await result
        const references = feedback === 'echoed path' ? ['/last.png'] : [longPath, '/last.png']
        const expectedBody = ['', '任务', '参考图片', ...references].join('\r')
        expect(write.mock.calls.flat().join('')).toBe(
          begin +
            "'/first.png'" +
            end +
            begin +
            "'" +
            longPath +
            "'" +
            end +
            begin +
            expectedBody +
            end +
            '\r'
        )
        expect(surface.listeners.size).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    }
  )
})
