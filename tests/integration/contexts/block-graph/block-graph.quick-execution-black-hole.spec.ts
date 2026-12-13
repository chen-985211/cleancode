import { join } from 'node:path'
import type { Locator } from 'playwright'
import type {} from '../../../fixtures/contexts/block-graph/quickExecution'
import { pollUntilState } from '../../../support/e2ePolling'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
import { setElectronContentSize } from '../../../support/e2eWindow'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'

const directory = join('test-results', 'quick-execution-black-hole')
const host = useElectronComponentWindow(
  { CLEANCODE_RASTER_WINDOW_MODE: undefined },
  { directory, scope: 'QuickExecutionBar in a real status bar with an in-memory slot.' }
)
beforeAll(async () => {
  await setElectronContentSize(host.application, { width: 480, height: 560 })
  await assertElectronRunsInBackground(host.application)
})

it.each([
  { theme: 'light', locale: 'zh-CN', surface: 'dock', reducedMotion: 'no-preference' },
  { theme: 'dark', locale: 'en', surface: 'arrangement', reducedMotion: 'reduce' }
] as const)(
  'draws a moving disk and brightens it over the $surface clear target in $theme mode',
  async ({ theme, locale, surface, reducedMotion }) => {
    const { page } = host
    await page.emulateMedia({ reducedMotion })
    const url = host.baseUrl + 'tests/fixtures/contexts/block-graph/quickExecution.html'
    await page.goto(`${url}?theme=${theme}&locale=${locale}`)
    if (surface === 'arrangement') {
      await page.getByRole('button', { name: 'Add canvas object' }).click()
      await page.getByRole('button', { name: 'Arrange quick slots' }).click()
      await page
        .locator('[data-quick-execution-arrangement][data-surface-motion-state="open"]')
        .waitFor()
    }
    const slot = page.locator(
      `[data-quick-execution-slots="${surface}"] [data-quick-execution-slot="1"]`
    )
    await slot.hover()
    const box = (await slot.boundingBox())!
    // A release during the entrance must aim at the same point as a later release.
    const hole = page.locator('[data-quick-execution-trash]')
    const centerInBar = () =>
      hole.evaluate((node) => {
        const rect = node.getBoundingClientRect()
        const bar = node.closest('[data-quick-execution-bar]')!.getBoundingClientRect()
        return {
          x: rect.left + rect.width / 2 - bar.right,
          y: rect.top + rect.height / 2 - bar.top
        }
      })
    const start = await centerInBar()
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y - 24, { steps: 4 })
    const target = page.locator('[data-quick-execution-trash][aria-hidden="false"]')
    await target.waitFor()
    const visual = target.locator('[data-quick-execution-black-hole="webgl"] canvas')
    await visual.waitFor()
    await target.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)))
    const end = await centerInBar()
    expect(end.x).toBeCloseTo(start.x, 0)
    expect(end.y).toBeCloseTo(start.y, 0)
    const bounds = (await visual.boundingBox())!
    expect(bounds.width).toBeGreaterThanOrEqual(105)
    expect(bounds.height).toBeGreaterThan(36)
    expect(bounds.y + bounds.height).toBeLessThan(box.y)
    const idle = await readDisk(visual)
    expect(idle.centerAlpha).toBeGreaterThan(240)
    expect(idle.centerLight).toBeLessThan(40)
    expect(idle.cornerAlpha).toBe(0)
    expect(idle.brightPixels).toBeGreaterThan(20)
    expect(idle.changedPixels).toBeGreaterThan(20)
    await visual.screenshot({ path: join(directory, `${theme}-disk.png`) })

    await page.mouse.move(bounds.x + 6, bounds.y + 6, { steps: 4 })
    const hint = target.locator('.quick-execution__black-hole-hint')
    await hint.waitFor()
    const captured = await pollUntilState({
      description: 'brighter moving disk under the dragged shortcut',
      observe: () => readDisk(visual),
      accept: (frame) => frame.light > idle.light * 1.08 && frame.changedPixels > 20,
      timeoutMs: 5_000
    })
    expect(captured.centerLight).toBeLessThan(40)
    await page.screenshot({ path: join(directory, `${theme}-target.png`) })
    const tip = (await hint.boundingBox())!
    const proxy = (await page.locator('[data-quick-execution-drag-proxy]').boundingBox())!
    expect(tip.x).toBeGreaterThanOrEqual(0)
    expect(tip.x + tip.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth))
    expect(tip.y + tip.height).toBeLessThanOrEqual(proxy.y)

    await page.mouse.move(box.x + box.width / 2, box.y - 24)
    await hint.waitFor({ state: 'detached' })
    await pollUntilState({
      description: 'disk returning to its resting brightness without freezing',
      observe: () => readDisk(visual),
      accept: (frame) => frame.light < idle.light * 1.08 && frame.changedPixels > 20,
      timeoutMs: 5_000
    })
    const context = await visual.evaluateHandle((canvas: HTMLCanvasElement) =>
      canvas.getContext('webgl2')!
    )
    if (surface === 'arrangement') {
      await context.evaluate((gl) => gl.getExtension('WEBGL_lose_context')!.loseContext())
      const fallback = target.locator('[data-quick-execution-black-hole="static"]')
      await fallback.waitFor()
      expect(await fallback.evaluate((node) => getComputedStyle(node).backgroundImage)).not.toBe(
        'none'
      )
      // Chromium can paint a broken-canvas badge over the lost WebGL surface.
      expect(await target.locator('canvas').isVisible()).toBe(false)
      await target.screenshot({ path: join(directory, 'fallback.png') })
    }
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await page.mouse.up()
    await page.locator('[data-quick-execution-black-hole]').waitFor({ state: 'detached' })
    expect(await page.evaluate(() => window.clearedQuickSlots)).toEqual([1])
    await page.waitForFunction((gl) => gl.isContextLost(), context)
    await context.dispose()
  },
  30_000
)

async function readDisk(visual: Locator) {
  return visual.evaluate(async (canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext('webgl2')
    if (!gl) throw new Error('WebGL2 unavailable in the raster fixture')
    const { width, height } = canvas
    // Read after the production frame and before compositing discards its drawing buffer.
    const read = async () => {
      await new Promise(requestAnimationFrame)
      const pixels = new Uint8Array(width * height * 4)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      return pixels
    }
    const first = await read()
    const next = await read()
    let light = 0
    let brightPixels = 0
    let changedPixels = 0
    for (let i = 1; i < next.length; i += 4) {
      light += next[i]
      if (next[i] > 180) brightPixels++
      if (Math.abs(first[i] - next[i]) > 2) changedPixels++
    }
    const center = 4 * (Math.floor(height / 2) * width + Math.floor(width / 2))
    return {
      light,
      brightPixels,
      changedPixels,
      cornerAlpha: next[3],
      centerAlpha: next[center + 3],
      centerLight: next[center + 1]
    }
  })
}
