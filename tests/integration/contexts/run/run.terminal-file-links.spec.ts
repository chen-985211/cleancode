import { createRequire } from 'node:module'
import type { ILink, Terminal } from '@xterm/xterm'
import {
  createTerminalFileLinkProvider,
  readTerminalLogicalLine
} from '../../../../src/contexts/run/presentation/terminal-surface/terminalFileLinks'
import { readTerminalImages } from '../../../../src/contexts/run/presentation/terminal-surface/terminalImageLinks'

const { Terminal: Xterm } = createRequire(import.meta.url)('@xterm/xterm') as {
  Terminal: typeof Terminal
}

async function withOutput(cols: number, output: string, check: (terminal: Terminal) => void) {
  const terminal = new Xterm({ cols, rows: 10, allowProposedApi: true })
  try {
    await new Promise<void>((resolve) => terminal.write(output, resolve))
    check(terminal)
  } finally {
    terminal.dispose()
  }
}

function fileLinks(terminal: Terminal, row: number) {
  const provider = createTerminalFileLinkProvider(
    terminal,
    () => undefined,
    undefined,
    undefined,
    () => readTerminalImages(terminal).images
  )
  let links: ILink[] = []
  provider.provideLinks(row, (result) => {
    links = result ?? []
  })
  return links
}

it.each([
  'file://server/actual.ts',
  'file:///bad%ZZ.ts',
  'https://example.org/other.ts',
  'ssh:remote.ts'
])('does not expose an OSC 8 label as a local source file for %s', async (uri) => {
  await withOutput(
    60,
    '\x1b]8;;' + uri + '\x07./local.ts:5\x1b]8;;\x07 ./safe.ts:7',
    (terminal) => {
      expect(fileLinks(terminal, 1).map((link) => link.text)).toEqual(['./safe.ts:7'])
    }
  )
})

it('excludes a wrapped source path even when only some of its cells carry OSC 8', async () => {
  await withOutput(10, './folder/\x1b]8;;file://server/real.ts\x07a.ts\x1b]8;;\x07', (terminal) => {
    expect(fileLinks(terminal, 1)).toEqual([])
    expect(fileLinks(terminal, 2)).toEqual([])
  })
})

it('skips the null cell before a wrapped wide glyph and maps the entire path to the right cells', async () => {
  await withOutput(10, './images/截图.png', (terminal) => {
    const target = './images/截图.png'
    const range = { start: { x: 1, y: 1 }, end: { x: 8, y: 2 } }
    expect(readTerminalLogicalLine(terminal, 1).text).toBe(target)
    expect(readTerminalImages(terminal).images).toEqual([{ target, range, explicit: false }])
    for (const row of [1, 2])
      expect(fileLinks(terminal, row)).toMatchObject([{ text: target, range }])
  })
})

it('preserves literal spaces before wide glyphs in a quoted path', async () => {
  await withOutput(10, '"./shots/ 截图.png"', (terminal) => {
    expect(readTerminalImages(terminal).images).toMatchObject([{ target: './shots/ 截图.png' }])
  })
})

it('passes the location without diagnostic text to both hover and modifier-click', async () => {
  await withOutput(80, 'src/app.ts:17:3: error', (terminal) => {
    const hover = vi.fn()
    const open = vi.fn()
    const provider = createTerminalFileLinkProvider(terminal, open, hover)
    const event = { ctrlKey: true } as MouseEvent
    provider.provideLinks(1, (links) => {
      const link = links![0]!
      link.hover!(event, link.text)
      link.activate(event, link.text)
    })
    expect(open).toHaveBeenCalledWith('src/app.ts:17:3')
    expect(hover).toHaveBeenCalledWith('src/app.ts:17:3', event, {
      start: { x: 1, y: 1 },
      end: { x: 15, y: 1 }
    })
  })
})
