import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { canonicalTerminalPalettes } from '../../src/contexts/run/application/dto/TerminalPalette.generated'
import { pollUntilState } from './e2ePolling'
import { captureTerminalGlyphs } from './terminalProjectionChecks'

const restore = (page: Page, line: string) =>
  page.evaluate((data) => window.terminalIndexedFixture.restoreContent('\x1b[?25l' + data), line)
const theme = (page: Page, value: 'light' | 'dark') =>
  page.evaluate((target) => window.terminalIndexedFixture.theme(target), value)
const ink = (page: Page, renderer: string) =>
  captureTerminalGlyphs(page, renderer).then(({ grid }) => grid.slice(0, 4))
async function evidence(page: Page, name: string) {
  const dir = join(process.cwd(), 'test-results', 'terminal-projection-frames')
  await mkdir(dir, { recursive: true })
  await page.locator('.terminal-theme-projection').screenshot({ path: join(dir, name + '.png') })
}

export const projectionFrameChecks = {
  async synchronized(page: Page, renderer: string) {
    await restore(page, '██ \x1b[31m██\x1b[0m')
    const margin = () =>
      page
        .locator('.terminal-theme-projection')
        .evaluate((el) => getComputedStyle(el).backgroundColor)
    const nativeMargin = await margin()
    const native = await ink(page, renderer)
    await theme(page, 'light')
    const projected = await pollUntilState({
      description: 'first complete projected frame',
      timeoutMs: 5000,
      observe: () => ink(page, renderer),
      accept: (frame) => frame[0] !== native[0] && frame[0] !== frame[2]
    })
    const projectedMargin = await margin()
    for (const [target, before, after] of [
      ['dark', projected, native],
      ['light', native, projected]
    ] as const) {
      await page.evaluate(async (target) => {
        const f = window.terminalIndexedFixture
        await f.write('\x1b[?2026h')
        // Let each preference reach the observer before requesting the final theme.
        for (const next of [target, target === 'dark' ? 'light' : 'dark', target] as const) {
          f.theme(next)
          await Promise.resolve()
        }
      }, target)
      expect(await ink(page, renderer)).toEqual(before)
      expect(await margin()).toBe(target === 'dark' ? projectedMargin : nativeMargin)
      await evidence(page, renderer + '-buffered-' + target)
      await page.evaluate(() => window.terminalIndexedFixture.write('\x1b[?2026l'))
      await pollUntilState({
        description: 'theme frame after DEC 2026 ends',
        timeoutMs: 5000,
        observe: () => ink(page, renderer),
        accept: (frame) => frame.every((pixel, i) => pixel === after[i])
      })
    }
  },
  async saturated(page: Page, renderer: string) {
    const matte = '\x1b[48;2;18;52;86m'
    await restore(page, matte + '   ██ \x1b[38;2;65;102;136m██\x1b[0m \x1b[38;2;65;102;136m██')
    await page.evaluate(() => {
      const f = window.terminalIndexedFixture
      f.setColorPairs([{ role: 'background', dark: 0x123456, light: 0x0000ff }])
      f.theme('light')
    })
    const frame = await pollUntilState({
      description: 'saturated blue matte and foreground on a mapped cell',
      timeoutMs: 5000,
      observe: () => ink(page, renderer),
      accept: ([bg, fg, explicit, control]) =>
        bg === 0x0000ff &&
        fg === Number.parseInt(canonicalTerminalPalettes.light.foreground.slice(1), 16) &&
        explicit === control
    })
    expect(frame[2]).not.toBe(frame[0])
    await evidence(page, renderer + '-saturated')
    // Spaces also carry the mapped background.
    await restore(page, matte + '   ')
    await pollUntilState({
      description: 'blank mapped cells to retain the target background',
      timeoutMs: 5000,
      observe: () => ink(page, renderer),
      accept: ([bg, adjacent]) => bg === 0x0000ff && adjacent !== bg
    })
  },
  async bitmap(page: Page, renderer: string) {
    await restore(page, '██')
    const rasterCost = () => page.evaluate(() => window.terminalIndexedFixture.rasterCost())
    const base = await rasterCost()
    expect(base).toBeGreaterThan(0)
    await theme(page, 'light')
    const waitForForeground = (value: 'light' | 'dark', backend = renderer) =>
      pollUntilState({
        description: `${backend} terminal to paint the ${value} foreground`,
        timeoutMs: 5000,
        observe: async () => (await ink(page, backend))[0],
        accept: (pixel) =>
          pixel === Number.parseInt(canonicalTerminalPalettes[value].foreground.slice(1), 16)
      })
    await waitForForeground('light')
    expect(await rasterCost()).toBe(base)
    await theme(page, 'dark')
    await waitForForeground('dark')
    if (renderer !== 'webgl') return
    await theme(page, 'light')
    await waitForForeground('light')
    await page.locator('.xterm-screen canvas').evaluateAll((canvases) => {
      for (const canvas of canvases) {
        const gl = (canvas as HTMLCanvasElement).getContext('webgl2')
        gl?.getExtension('WEBGL_lose_context')?.loseContext()
      }
    })
    await page.locator('[data-terminal-renderer="dom"]').waitFor()
    await waitForForeground('light', 'dom')
    expect(await rasterCost()).toBe(base)
  }
}
