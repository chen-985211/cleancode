import {
  TerminalPasteController,
  analyzeTerminalPaste,
  pasteTerminalDraft,
  quoteTerminalFilePaths,
  splitTerminalPasteChunks
} from '../../../../src/contexts/run/presentation/terminal-surface/terminalPaste'

describe('terminal paste', () => {
  it.each([
    [true, ['\u001b[200~', '标题\r备注\t🙂', '\u001b[201~']],
    [false, ['标题 备注 🙂']]
  ] as const)(
    'inserts multiline draft text without submitting it (bracketed %s)',
    async (bracketed, expected) => {
      const writes: string[] = []
      await pasteTerminalDraft('标题\r\n备注\t🙂', bracketed, async (input) => {
        writes.push(input)
      })
      expect(writes).toEqual(expected)
    }
  )
  it.each(['a\x1b[201~b', 'a\u009bb', 'x'.repeat(1024 * 1024 + 1)])(
    'rejects an unsafe draft before writing',
    async (input) => {
      const write = vi.fn()
      await expect(pasteTerminalDraft(input, true, write)).rejects.toThrow()
      expect(write).not.toHaveBeenCalled()
    }
  )
  it('splits on Unicode boundaries without exceeding the UTF-8 chunk budget', () => {
    const chunks = splitTerminalPasteChunks('ab界🙂cd', 5)

    expect(chunks.join('')).toBe('ab界🙂cd')
    expect(chunks.every((chunk) => new TextEncoder().encode(chunk).byteLength <= 5)).toBe(true)
  })

  it('detects high-risk controls and enforces the total byte cap', () => {
    expect(analyzeTerminalPaste('safe\ntext')).toMatchObject({ highRisk: false, accepted: true })
    expect(analyzeTerminalPaste('rm -rf /\u001b[2J')).toMatchObject({
      highRisk: true,
      accepted: true
    })
    expect(analyzeTerminalPaste('x'.repeat(1024 * 1024 + 1))).toMatchObject({ accepted: false })
  })

  it('always closes bracketed paste mode when a queued paste is cancelled', async () => {
    const writes: string[] = []
    const controller = new TerminalPasteController({
      chunkBytes: 4,
      write: async (chunk) => {
        writes.push(chunk)
        if (chunk === 'abcd') controller.cancel()
      }
    })

    await controller.paste('abcdef', { bracketedPasteMode: true })

    expect(writes).toEqual(['\u001b[200~', 'abcd', '\u001b[201~'])
  })

  it('cancels a superseded request before it writes any bytes', async () => {
    const writes: string[] = []
    const controller = new TerminalPasteController({
      write: async (chunk) => {
        writes.push(chunk)
      }
    })

    const first = controller.paste('first', { bracketedPasteMode: true })
    const second = controller.paste('second', { bracketedPasteMode: false })
    await Promise.all([first, second])

    expect(writes).toEqual(['second'])
  })

  it('quotes file paths as inert shell arguments', () => {
    expect(quoteTerminalFilePaths(['/work/a b.txt', "/work/it's.txt"])).toBe(
      "'/work/a b.txt' '/work/it'\\''s.txt'"
    )
  })
})
