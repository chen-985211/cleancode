import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { CodexAgentProviderContribution } from '../../../../src/contexts/agent/infrastructure/providers/codex/CodexAgentProviderContribution'
import { useTerminalPresentationWindow } from '../../../support/terminalPresentationWindow'
import {
  captureTerminalGlyphs,
  expectProjectionColorContinuity
} from '../../../support/terminalProjectionChecks'

const electron = useTerminalPresentationWindow()
const output = join(process.cwd(), 'test-results', 'terminal-projection-transitions')
const write = (data: string) =>
  electron.page.evaluate((chunk) => window.terminalIndexedFixture.write(chunk), data)
const ink = async (renderer: string) =>
  (await captureTerminalGlyphs(electron.page, renderer)).grid.slice(0, 3)

async function projectedFrame(renderer: string) {
  await electron.mountIndexedGlyphs(renderer, 'dark')
  await electron.page.evaluate(async () => {
    const f = window.terminalIndexedFixture
    await f.restoreContent('\x1b[?25l██ \x1b[31m██\x1b[0m')
    f.theme('light')
  })
  const frame = [0x172033, 0xcc0000, 0xf2f4f5]
  await expect.poll(() => ink(renderer), { timeout: 5000 }).toEqual(frame)
  return frame
}

beforeAll(() => mkdir(output, { recursive: true }))

describe.each(['dom', 'webgl'])('%s terminal reflow', (renderer) => {
  // Compile the fixture and initialize the renderer outside the search assertion's time budget.
  beforeEach(() => electron.mountIndexedGlyphs(renderer, 'dark'), 30_000)

  it('recolors search hits at their reflowed positions when the terminal narrows', async () => {
    const page = electron.page
    const errors: Error[] = []
    const onError = (error: Error) => errors.push(error)
    page.on('pageerror', onError)
    try {
      await page.evaluate(async () => {
        const f = window.terminalIndexedFixture
        await f.restoreContent('x'.repeat(60) + 'needle\r\nnext line\r\n')
        f.findNext('needle')
      })
      const hits = page.locator('.xterm-find-result-decoration')
      await hits.first().waitFor()
      const columns = await page.evaluate(async () => {
        const f = window.terminalIndexedFixture
        document.getElementById('root')!.style.width = '300px'
        while (f.dimensions().columns >= 60) await new Promise(requestAnimationFrame)
        f.theme('light')
        return f.dimensions().columns
      })
      await page.locator('[data-terminal-projected="true"]').waitFor()
      const columnOfHits = () =>
        hits.evaluateAll((elements) => {
          const screen = document.querySelector('.xterm-screen')!.getBoundingClientRect()
          const width = screen.width / window.terminalIndexedFixture.dimensions().columns
          return elements.map((el) =>
            Math.round((el.getBoundingClientRect().left - screen.left) / width)
          )
        })
      await expect.poll(columnOfHits).toEqual([60 % columns, 60 % columns])
      expect(errors.map((error) => error.message)).toEqual([])
    } finally {
      page.off('pageerror', onError)
    }
  })
})

it.each(['dom', 'webgl'])(
  'commits search decorations with the synchronized %s theme frame',
  async (renderer) => {
    await electron.mountIndexedGlyphs(renderer, 'dark')
    const page = electron.page
    await page.evaluate(async () => {
      const f = window.terminalIndexedFixture
      await f.restoreContent('\x1b[?25l    needle one\r\n    needle two\r\n')
      f.findNext('    needle')
    })
    const hits = page.locator('.xterm-find-result-decoration')
    const outlines = () =>
      hits.evaluateAll((elements) => elements.map((el) => getComputedStyle(el).outlineColor).sort())
    await expect.poll(() => hits.count()).toBe(3)
    const before = await outlines()
    // A space inside the inactive hit exposes its fill independently of the glyph and border.
    const matchFill = async () => (await captureTerminalGlyphs(page, renderer)).grid[32]
    const expectedFill = () =>
      page
        .locator('.terminal-theme-projection')
        .evaluate((el) =>
          Number.parseInt(
            getComputedStyle(el).getPropertyValue('--cc-terminal-search-match').trim().slice(1),
            16
          )
        )
    await expect.poll(matchFill).toBe(await expectedFill())
    await write('\x1b[?2026h')
    await page.evaluate(async () => {
      window.terminalIndexedFixture.theme('light')
      await new Promise(requestAnimationFrame)
    })
    expect(await outlines()).toEqual(before)
    await write('\x1b[?2026l')
    await page.locator('[data-terminal-projected="true"]').waitFor()
    const light = await page.locator('.terminal-theme-projection').evaluate((el) => {
      const style = getComputedStyle(el)
      const probe = document.createElement('span')
      return ['match', 'match', 'border']
        .map((name) => {
          probe.style.color = style.getPropertyValue('--cc-terminal-search-' + name).trim()
          return probe.style.color
        })
        .sort()
    })
    expect(light).not.toEqual(before)
    await expect.poll(outlines).toEqual(light)
    await expect.poll(matchFill).toBe(await expectedFill())
  }
)

it.each(['dom', 'webgl'])(
  'paints the %s reading insets with the OSC default background through theme changes and reset',
  async (renderer) => {
    await electron.mountIndexedGlyphs(renderer, 'dark', 'terminal')
    const page = electron.page
    await page.evaluate(async () => {
      const f = window.terminalIndexedFixture
      await f.restoreContent('ready\x1b]11;#202326\x07')
      f.theme('light')
    })
    const projection = page.locator('.terminal-theme-projection')
    await expectProjectionColorContinuity(page, projection, renderer + '-osc-source', 0x202326)
    await write('\x1b[?2026h\x1b]11;#315b42\x07')
    await expectProjectionColorContinuity(page, projection, renderer + '-osc-held', 0x202326)
    await write('\x1b[?2026l')
    await expectProjectionColorContinuity(page, projection, renderer + '-osc-changed', 0x315b42)
    await write('\x1b]111;\x07')
    await expectProjectionColorContinuity(page, projection, renderer + '-osc-reset', 0xf2f4f5)
  }
)

it.each(['dom', 'webgl'])(
  'preserves manual and empty selections when recoloring search matches in %s',
  async (renderer) => {
    await electron.mountIndexedGlyphs(renderer, 'dark')
    const page = electron.page
    await page.evaluate(async () => {
      const f = window.terminalIndexedFixture
      const history = 'history\r\n'.repeat(f.dimensions().rows)
      await f.restoreContent(history + 'needle one\r\nneedle two\r\nmanualword')
    })
    await page.locator('[data-terminal-content-ready="true"]').waitFor()
    await page.evaluate(() => window.terminalIndexedFixture.findNext('needle'))
    const screen = page.locator('.xterm-screen')
    const matches = screen.locator('.xterm-find-result-decoration')
    await matches.first().waitFor()
    const highlightedRows = () =>
      matches.evaluateAll((nodes) => {
        const styles = getComputedStyle(document.documentElement)
        const probe = document.createElement('span')
        return ['--cc-terminal-search-match', '--cc-terminal-search-border'].map((token) => {
          probe.style.color = styles.getPropertyValue(token).trim()
          return nodes
            .filter((el) => getComputedStyle(el).outlineColor === probe.style.color)
            .map((el) => el.getBoundingClientRect().top)
            .sort((a, b) => a - b)
        })
      })
    const selectedText = () =>
      page.locator('.xterm').evaluate((terminal) => {
        const clipboardData = new DataTransfer()
        terminal.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, clipboardData }))
        return clipboardData.getData('text/plain')
      })
    expect(await selectedText()).toBe('needle')
    const rows = await highlightedRows()
    expect(rows.map((group) => group.length)).toEqual([2, 1])
    const point = await screen.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const { columns, rows } = window.terminalIndexedFixture.dimensions()
      return { x: box.left + (3 * box.width) / columns, y: box.bottom - (0.5 * box.height) / rows }
    })
    await page.mouse.dblclick(point.x, point.y)
    expect(await selectedText()).toBe('manualword')
    const scroll = () =>
      page
        .locator('.xterm-scrollable-element > .scrollbar.vertical > .slider')
        .evaluate((el) => parseFloat((el as HTMLElement).style.top))
    const top = await scroll()
    expect(top).toBeGreaterThan(0)
    await page.evaluate(() => window.terminalIndexedFixture.theme('light'))
    await page.locator('[data-terminal-projected="true"]').waitFor()
    expect(await selectedText()).toBe('manualword')
    await expect.poll(highlightedRows).toEqual(rows)
    expect(await scroll()).toBe(top)
    await screen.screenshot({ path: join(output, renderer + '-light-search-selection.png') })
    await page.mouse.click(point.x, point.y)
    expect(await selectedText()).toBe('')
    await page.evaluate(() => window.terminalIndexedFixture.theme('dark'))
    await page.locator('[data-terminal-projected="false"]').waitFor()
    await expect.poll(highlightedRows).toEqual(rows)
    expect(await selectedText()).toBe('')
    await page.evaluate(() => window.terminalIndexedFixture.findNext('needle'))
    expect(await selectedText()).toBe('needle')
  },
  15_000
)

it.each(['dom', 'webgl'])(
  'keeps program colors and source palette reports in a projected %s shell',
  async (renderer) => {
    await electron.mountIndexedGlyphs(renderer, 'dark', 'terminal')
    const page = electron.page
    // The two explicit RGBs equal the dark terminal background and Codex composer.
    const line = '\x1b[?25l   \x1b[48;2;32;35;38m  \x1b[0m \x1b[48;2;58;61;64m  \x1b[0m'
    await page.evaluate((data) => window.terminalIndexedFixture.restoreContent(data), line)
    const query = '\x1b]4;7;?\x07'
    const reports = () =>
      page.evaluate(() =>
        window.terminalIndexedFixture.input().filter((data) => data.startsWith('\x1b]4;7;'))
      )
    await write(query)
    const sourceReports = await reports()
    expect(sourceReports).toHaveLength(1)
    await page.evaluate(() => window.terminalIndexedFixture.theme('light'))
    const expected = [0xf2f4f5, 0x202326, 0x3a3d40]
    await expect.poll(() => ink(renderer)).toEqual(expected)
    await write(query)
    expect(await reports()).toEqual([...sourceReports, ...sourceReports])
    await write('\x1b[?2026h\x1b]4;7;#123456\x07' + query)
    expect((await reports()).at(-1)).toBe('\x1b]4;7;rgb:1212/3434/5656\x1b\\')
    await write('\x1b[?2026l')
    await write('\x1b]11;#202326\x07')
    await expect.poll(() => ink(renderer)).toEqual([0x202326, ...expected.slice(1)])
    await write('\x1b]111;\x07')
    await expect.poll(() => ink(renderer)).toEqual(expected)
  }
)

it.each(['dom', 'webgl'])(
  'restores a complete %s workspace frame before synchronized output ends',
  async (renderer) => {
    const before = await projectedFrame(renderer)
    await write('\x1b[?2026h')
    const costs = await electron.page.evaluate(async () => {
      const f = window.terminalIndexedFixture
      const visible = f.rasterCost()
      f.switchWorkspaceAway()
      const retained = f.rasterCost()
      f.theme('dark')
      await f.write('\x1b[H\x1b[32m██\x1b[0m')
      f.switchWorkspaceBack()
      return { visible, retained }
    })
    expect(costs.retained).toBe(costs.visible)
    expect(await ink(renderer)).toEqual(before)
    await electron.page
      .locator('.xterm-screen')
      .screenshot({ path: join(output, renderer + '-workspace.png') })
    await write('\x1b[?2026l')
    await expect.poll(() => ink(renderer)).toEqual([0x4e9a06, 0xcc0000, 0x202326])
  },
  15_000
)

it.each(['dom', 'webgl'])(
  'preserves the painted %s frame on synchronous alternate-buffer entry and exit',
  async (renderer) => {
    const normal = await projectedFrame(renderer)
    await write('\x1b[?2026h\x1b[?1049h\x1b[H\x1b[32m██\x1b[0m')
    expect(await ink(renderer)).toEqual(normal)
    await electron.page
      .locator('.xterm-screen')
      .screenshot({ path: join(output, renderer + '-enter-alternate.png') })
    await write('\x1b[?2026l')
    const alternate = [0x4e9a06, normal[2], normal[2]]
    await expect.poll(() => ink(renderer)).toEqual(alternate)
    await write('\x1b[?2026h\x1b[?1049l')
    expect(await ink(renderer)).toEqual(alternate)
    await write('\x1b[?2026l')
    await expect.poll(() => ink(renderer)).toEqual(normal)
  }
)

it.each(['dark', 'light'] as const)(
  'shows and clears WebGL hover underlines on projected %s Codex messages',
  async (source) => {
    await electron.mountIndexedGlyphs('webgl', source)
    const pairs = new CodexAgentProviderContribution().descriptor.terminalColorPairs
    const page = electron.page
    await page.evaluate(
      async ({ source, pairs }) => {
        const f = window.terminalIndexedFixture
        const bg = source === 'dark' ? '67;70;72' : '237;239;240'
        f.setColorPairs(pairs)
        await f.restoreContent(
          '\x1b[?25l\x1b[48;2;' + bg + 'mhttps://example.com\r\n./src/file.ts\x1b[0m'
        )
        f.theme(source === 'dark' ? 'light' : 'dark')
        if (source === 'light') f.zoom(1.25)
      },
      { source, pairs }
    )
    const ready = page.locator(
      '[data-terminal-projected="true"] [data-terminal-content-ready="true"][data-terminal-renderer="webgl"]'
    )
    await ready.waitFor()
    const grid = await ready.locator('.xterm-screen').evaluate((screen) => {
      const bounds = screen.getBoundingClientRect()
      const { columns, rows } = window.terminalIndexedFixture.dimensions()
      return { x: bounds.left, y: bounds.top, w: bounds.width / columns, h: bounds.height / rows }
    })
    for (const [row, length] of [
      [0, 'https://example.com'.length],
      [1, './src/file.ts'.length]
    ] as const) {
      const y = Math.floor(grid.y + (row + 1) * grid.h - 3)
      const clip = {
        x: Math.ceil(grid.x + grid.w),
        y,
        width: Math.floor((length - 2) * grid.w),
        height: 3
      }
      await page.mouse.move(grid.x + 40 * grid.w, grid.y + 4 * grid.h)
      const baseline = await page.screenshot({ clip })
      await page.mouse.move(grid.x + 3 * grid.w, grid.y + (row + 0.5) * grid.h)
      await page.locator('.xterm-cursor-pointer').waitFor()
      // Capture the same viewport clip throughout; a locator screenshot can scroll the terminal.
      const hovered = await page.screenshot({
        clip,
        path: join(output, source + '-hover-' + row + '.png')
      })
      expect(hovered.equals(baseline), 'underline pixels on the visible composited screen').toBe(
        false
      )
      await page.mouse.move(grid.x + 40 * grid.w, grid.y + 4 * grid.h)
      await page.locator('.xterm-cursor-pointer').waitFor({ state: 'detached' })
      expect((await page.screenshot({ clip })).equals(baseline)).toBe(true)
    }
  },
  15000
)

describe.each(['dark', 'light'] as const)('DOM interaction while leaving a %s frame', (display) => {
  it.each(['focus', 'blur', 'hover', 'leave'] as const)(
    'holds the painted frame through %s until synchronized output ends',
    async (interaction) => {
      await electron.mountIndexedGlyphs('dom', 'dark')
      const page = electron.page
      const next = display === 'dark' ? 'light' : 'dark'
      await page.evaluate(async (theme) => {
        const f = window.terminalIndexedFixture
        // Wrap the URL so the final redraw must underline the correct cells on both rows.
        const column = f.dimensions().columns - 7
        await f.restoreContent(`\x1b[?25l██ \x1b[31m██\x1b[0m\x1b[${column}Ghttps://example.com`)
        f.theme(theme)
      }, display)
      const screen = page.locator('.xterm-screen')
      const textarea = page.locator('.xterm-helper-textarea')
      const link = page.locator('.xterm-cursor-pointer')
      const underlinedText = () =>
        screen.locator('.xterm-rows span').evaluateAll((spans) =>
          spans
            .filter((s) => (s as HTMLElement).style.textDecorationLine === 'underline')
            .map((s) => s.textContent)
            .join('')
        )
      const point = await screen.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const { columns, rows } = window.terminalIndexedFixture.dimensions()
        return { x: r.x + (2.5 * r.width) / columns, y: r.y + (1.5 * r.height) / rows }
      })
      const hover = async (active: boolean) => {
        await page.mouse.move(active ? point.x : 1, active ? point.y : 1)
        await link.waitFor({ state: active ? 'attached' : 'detached' })
      }
      await hover(false)
      if (interaction === 'blur') await textarea.focus()
      if (interaction === 'focus') await textarea.blur()
      await page
        .locator(
          `[data-terminal-projected="${display === 'light'}"] [data-terminal-content-ready="true"]`
        )
        .waitFor()
      if (interaction === 'leave') {
        const idle = await screen.screenshot()
        await hover(true)
        await expect.poll(underlinedText).toBe('https://example.com')
        expect(
          (await screen.screenshot()).equals(idle),
          'visible underline before the freeze'
        ).toBe(false)
      }
      const before = await screen.screenshot()
      await write('\x1b[?2026h')
      await page.evaluate<void, typeof display>(
        (theme) => window.terminalIndexedFixture.theme(theme),
        next
      )
      if (interaction === 'blur') await textarea.blur()
      if (interaction === 'focus') await textarea.focus()
      if (interaction === 'hover' || interaction === 'leave') await hover(interaction === 'hover')
      const during = await screen.screenshot({
        path: join(output, `dom-${display}-synchronized-${interaction}.png`)
      })
      expect(during.equals(before), 'same visible pixels before the flush').toBe(true)
      await write('\x1b[?2026l')
      await expect
        .poll(async () => (await ink('dom'))[0])
        .toBe(next === 'light' ? 0x172033 : 0xd6dee8)
      if (interaction === 'focus' || interaction === 'blur') {
        expect(await screen.locator('.xterm-rows.xterm-focus').count()).toBe(
          interaction === 'focus' ? 1 : 0
        )
      }
      if (interaction === 'hover' || interaction === 'leave') {
        await expect.poll(underlinedText).toBe(interaction === 'hover' ? 'https://example.com' : '')
      }
      if (interaction === 'hover') {
        const hovered = await screen.screenshot()
        await hover(false)
        await expect.poll(underlinedText).toBe('')
        expect(
          (await screen.screenshot()).equals(hovered),
          'visible underline after the flush'
        ).toBe(false)
      }
    }
  )
})

it.each(['dom', 'webgl'])(
  'keeps a pending terminal mount from continuing in the next %s document',
  async (renderer) => {
    const { page } = electron
    // The first document loads, but its terminal never becomes ready.
    await page.route(
      '**/terminalIndexedGlyphs.html?*',
      (route) => route.fulfill({ contentType: 'text/plain', body: 'Waiting for terminal' }),
      { times: 1 }
    )
    const pending = electron.mountIndexedGlyphs('dom', 'dark')
    await page.getByText('Waiting for terminal').waitFor()
    await Promise.all([
      expect(pending).rejects.toThrow('Terminal fixture mount was superseded'),
      electron.mountIndexedGlyphs(renderer, 'dark')
    ])
  },
  30_000
)
