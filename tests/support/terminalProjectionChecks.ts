import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from 'playwright'
import type {} from '../fixtures/terminalIndexedGlyphs'
import { pollUntilState } from './e2ePolling'

const output = join(process.cwd(), 'test-results', 'terminal-projection-review')

export async function checkEffectiveBoldSlots(page: Page, renderer: string): Promise<void> {
  const paint = (osc: string) =>
    page.evaluate(
      (data) => window.terminalIndexedFixture.write(data),
      osc + '\x1b[H\x1b[1;37m██\x1b[0m \x1b[1;97m██\x1b[0m'
    )
  await page.evaluate(async () => {
    await window.terminalIndexedFixture.restoreContent('\x1b[?25l')
    window.terminalIndexedFixture.theme('dark')
  })
  await paint('')
  const readPair = async () => (await captureTerminalGlyphs(page, renderer)).grid.slice(0, 2)
  const native = (await readPair())[1]!
  const waitForNativePair = () =>
    pollUntilState({
      description: 'bold ANSI 7 and 15 to render with the native bright slot',
      observe: readPair,
      accept: ([a, b]) => a === native && b === native,
      timeoutMs: 5000
    })
  await paint('\x1b]4;7;#123456\x07')
  await waitForNativePair()
  await paint('\x1b]4;15;#234567\x07')
  await pollUntilState({
    description: 'both bold glyphs to render the custom bright slot',
    observe: readPair,
    accept: ([a, b]) => a === b && a !== native,
    timeoutMs: 5000
  })
  await paint('\x1b]104;15\x07')
  await waitForNativePair()
}

export async function checkTerminalPunctuation(
  page: Page,
  source: 'dark' | 'light'
): Promise<void> {
  await page.evaluate(async (theme) => {
    const f = window.terminalIndexedFixture
    await f.restoreContent('\x1b[?25l\x1b[31m，，，，\x1b[0;48;2;68;70;73mMARK\x1b[0m')
    f.theme(theme === 'dark' ? 'light' : 'dark')
  }, source)
  await page.locator('[data-terminal-projected="true"] .xterm-rows').waitFor()
  await mkdir(output, { recursive: true })
  await page
    .locator('.terminal-theme-projection')
    .screenshot({ path: join(output, source + '-punctuation.png') })
  const positions = await page.evaluate(() => {
    const screen = document
      .querySelector('.terminal-viewport .xterm-screen')!
      .getBoundingClientRect()
    const grid = (screen.width / window.terminalIndexedFixture.dimensions().columns) * 8
    const row = document.querySelector('.terminal-viewport .xterm-rows')!
    const mark = Array.from(row.querySelectorAll('span')).find((span) =>
      span.textContent.includes('MARK')
    )!
    return { marker: mark.getBoundingClientRect().left - screen.left, grid }
  })
  await writeFile(join(output, source + '-punctuation.json'), JSON.stringify(positions, null, 2))
  expect(Math.abs(positions.marker - positions.grid)).toBeLessThan(1)
}

export async function checkTerminalPreedit(
  page: Page,
  renderer: string,
  source: 'dark' | 'light'
): Promise<void> {
  const zoom = source === 'light' ? 1.25 : 1
  await page.evaluate(
    async ({ source, zoom }) => {
      const f = window.terminalIndexedFixture
      await f.restoreContent(
        '\x1b[?25l\x1b[2;1H\x1b[38;5;9m████████████████████████\x1b[0m\x1b[2;3H'
      )
      f.theme(source === 'dark' ? 'light' : 'dark')
      if (zoom !== 1) f.zoom(zoom)
    },
    { source, zoom }
  )
  const cdp = await page.context().newCDPSession(page)
  const setInkVisible = (visible: boolean) =>
    page
      .locator('.xterm-screen canvas, .xterm-screen .xterm-rows')
      .evaluateAll((elements, show) => {
        for (const element of elements)
          (element as HTMLElement).style.visibility = show ? '' : 'hidden'
      }, visible)
  const composition = page.locator('.composition-view.active')
  await mkdir(output, { recursive: true })
  await page.locator('.xterm-helper-textarea').focus()
  const screen = page.locator('.xterm-screen')
  await page.locator('[data-terminal-projected="true"] .xterm-screen').waitFor()
  const [neighbor, cursor] = await screen.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const { columns, rows } = window.terminalIndexedFixture.dimensions()
    const center = (column: number) => ({
      x: Math.floor(r.left + ((column + 0.5) * r.width) / columns),
      y: Math.floor(r.top + (1.5 * r.height) / rows),
      width: 1,
      height: 1
    })
    return [center(16), center(2)]
  })
  const shot = (clip: typeof neighbor) => page.screenshot({ clip })
  const adjacentInk = await shot(neighbor!)
  const cursorInk = await shot(cursor!)
  await setInkVisible(false)
  expect((await shot(neighbor!)).equals(adjacentInk)).toBe(false)
  expect((await shot(cursor!)).equals(cursorInk)).toBe(false)
  await setInkVisible(true)
  try {
    for (const text of ['に', '日本語']) {
      await cdp.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length
      })
      await page.waitForFunction(
        (t) => document.querySelector('.composition-view.active')?.textContent === t,
        text
      )
      await composition.screenshot({ path: join(output, `${source}-${renderer}-preedit.png`) })
      const clip = await composition.evaluate((el, zoom) => {
        const r = el.getBoundingClientRect()
        // At fractional zoom the compositor blends the outer device pixel with the ink below.
        // Compare whole CSS pixels inside the fully covered part of the composition.
        const inset = Number.isInteger(zoom) ? 0 : 1 / window.devicePixelRatio
        const x = Math.ceil(r.left + inset)
        const y = Math.ceil(r.top + inset)
        return {
          x,
          y,
          width: Math.floor(r.right - inset) - x,
          height: Math.floor(r.bottom - inset) - y
        }
      }, zoom)
      const actual = await page.screenshot({ clip })
      await setInkVisible(false)
      const reference = await page.screenshot({ clip })
      await setInkVisible(true)
      if (!actual.equals(reference)) {
        const failure = join(
          process.cwd(),
          'test-results',
          'integration-failures',
          'terminal-preedit'
        )
        const stem = join(failure, `${source}-${renderer}-${text}`)
        await mkdir(failure, { recursive: true })
        await writeFile(stem + '-actual.png', actual)
        await writeFile(stem + '-reference.png', reference)
        await page.screenshot({ path: stem + '-viewport.png' })
        expect(actual.equals(reference), JSON.stringify({ text, clip })).toBe(true)
      }
      expect((await shot(neighbor!)).equals(adjacentInk)).toBe(true)
    }
    await cdp.send('Input.insertText', { text: '日本語' })
    await composition.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => window.terminalIndexedFixture.input().length > 0)
    expect(await page.evaluate(() => window.terminalIndexedFixture.input())).toEqual(['日本語'])
    expect((await shot(cursor!)).equals(cursorInk)).toBe(true)
    await cdp.send('Input.imeSetComposition', { text: '中文', selectionStart: 2, selectionEnd: 2 })
    await composition.waitFor()
    await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
    await composition.waitFor({ state: 'hidden' })
    expect(await page.evaluate(() => window.terminalIndexedFixture.input())).toEqual(['日本語'])
    expect((await shot(cursor!)).equals(cursorInk)).toBe(true)
  } finally {
    await cdp.detach()
  }
}

export async function captureTerminalGlyphs(page: Page, renderer: string) {
  const view = page.locator('[data-terminal-content-ready="true"]')
  await view.waitFor()
  expect(await view.getAttribute('data-terminal-renderer')).toBe(renderer)
  const png = await view.locator('.xterm-screen').screenshot()
  return page.evaluate(async (base64) => {
    const im = new Image()
    im.src = 'data:image/png;base64,' + base64
    await im.decode()
    const canvas = document.createElement('canvas')
    canvas.width = im.naturalWidth
    canvas.height = im.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(im, 0, 0)
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const { rows, columns } = window.terminalIndexedFixture.dimensions()
    const at = (x: number, y: number) => {
      const i =
        4 *
        (Math.floor((y * canvas.height) / rows) * canvas.width +
          Math.floor((x * canvas.width) / columns))
      return data[i]! * 65536 + data[i + 1]! * 256 + data[i + 2]!
    }
    return {
      grid: Array.from({ length: 256 }, (_, i) => at(3 * (i % 32) + 0.5, Math.floor(i / 32) + 0.5)),
      defaults: [at(0.5, 9.5), at(3.5, 9.5), at(6.5, 9.5)],
      control: [at(0.5, 8.5), at(3.5, 8.5), at(6.5, 8.5), at(9.5, 8.5)]
    }
  }, png.toString('base64'))
}

export async function expectProjectionColorContinuity(
  page: Page,
  projection: Locator,
  scenario: string,
  expectedBackground?: number
): Promise<void> {
  const content = projection
    .locator(':scope > .agent-terminal-viewport, :scope > .terminal-viewport')
    .first()
  await page.waitForFunction(() =>
    document.querySelector(
      '[data-terminal-projected="true"] > [data-terminal-content-ready="true"]'
    )
  )
  expect(await content.evaluate((element) => getComputedStyle(element).filter)).toBe('none')
  expect(await projection.evaluate((element) => getComputedStyle(element).filter)).toBe('none')

  const colors = await readProjectionColors(page, projection, scenario)
  if (expectedBackground !== undefined) {
    const { red, green, blue } = colors.content
    expect((red << 16) | (green << 8) | blue, scenario).toBe(expectedBackground)
  }
  const distances = {
    bottom: maximumColorDistance(colors.content, colors.bottom),
    left: maximumColorDistance(colors.content, colors.left),
    top: maximumColorDistance(colors.content, colors.top)
  }
  const message = `${scenario} projection colors: ${JSON.stringify(colors)}`
  expect(distances.bottom, message).toBeLessThanOrEqual(2)
  expect(distances.left, message).toBeLessThanOrEqual(2)
  expect(distances.top, message).toBeLessThanOrEqual(2)
}

interface PixelColor {
  readonly blue: number
  readonly green: number
  readonly red: number
}

async function readProjectionColors(
  page: Page,
  projection: Locator,
  kind: string
): Promise<{
  readonly bottom: PixelColor
  readonly content: PixelColor
  readonly left: PixelColor
  readonly top: PixelColor
}> {
  const geometry = await projection.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const content = element.firstElementChild
    if (!content) throw new Error('Terminal theme projection has no content.')
    const contentBounds = content.getBoundingClientRect()
    const leftInset = contentBounds.left - bounds.left
    const topInset = contentBounds.top - bounds.top
    const bottomInset = bounds.bottom - contentBounds.bottom

    if (Math.min(leftInset, topInset, bottomInset) < 1)
      throw new Error('Missing terminal reading inset')
    return {
      cssHeight: bounds.height,
      cssWidth: bounds.width,
      sampleBottomY: bounds.height - bottomInset / 2,
      sampleContentX: contentBounds.right - bounds.left - 24,
      sampleContentY: contentBounds.top - bounds.top + contentBounds.height / 2,
      sampleLeftX: leftInset / 2,
      sampleTopY: topInset / 2
    }
  })
  const screenshot = await projection.screenshot({
    path: join(output, kind + '-reading-insets.png')
  })

  return page.evaluate(
    async ({
      base64Png,
      cssHeight,
      cssWidth,
      sampleBottomY,
      sampleContentX,
      sampleContentY,
      sampleLeftX,
      sampleTopY
    }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${base64Png}`
      await image.decode()

      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Unable to sample terminal theme projection.')
      context.drawImage(image, 0, 0)

      const scaleX = canvas.width / cssWidth
      const scaleY = canvas.height / cssHeight
      const read = (cssX: number, cssY: number) => {
        const pixel = context.getImageData(
          Math.max(0, Math.min(canvas.width - 1, Math.round(cssX * scaleX))),
          Math.max(0, Math.min(canvas.height - 1, Math.round(cssY * scaleY))),
          1,
          1
        ).data
        return { blue: pixel[2]!, green: pixel[1]!, red: pixel[0]! }
      }

      return {
        bottom: read(sampleContentX, sampleBottomY),
        content: read(sampleContentX, sampleContentY),
        left: read(sampleLeftX, sampleContentY),
        top: read(sampleContentX, sampleTopY)
      }
    },
    {
      base64Png: screenshot.toString('base64'),
      ...geometry
    }
  )
}

function maximumColorDistance(left: PixelColor, right: PixelColor): number {
  return Math.max(
    Math.abs(left.red - right.red),
    Math.abs(left.green - right.green),
    Math.abs(left.blue - right.blue)
  )
}
