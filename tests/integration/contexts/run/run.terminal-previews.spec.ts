import { join } from 'node:path'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import type {} from '../../../fixtures/terminalSurfacePresentation'

const directory = join('test-results', 'terminal-previews')
const fixture = useElectronComponentWindow(undefined, {
  directory,
  scope: 'Terminal path previews, inline layout, selection, hover, zoom and redraw'
})

it.each(['dark', 'light'])(
  'shows an inline screenshot between selectable lines and hovers a highlighted code location (%s)',
  async (theme) => {
    const page = fixture.page
    page.setDefaultTimeout(3000)
    await page.goto(fixture.baseUrl + 'tests/fixtures/terminalSurfacePresentation.html')
    await page.waitForFunction(() => Boolean(window.terminalPresentationFixture))
    await page.evaluate(async (theme) => {
      document.documentElement.dataset.theme = theme
      const app = window.terminalPresentationFixture
      app.mount({ previews: true, width: theme === 'light' ? 400 : 640 })
      const host = document.getElementById('terminal')!
      host.style.transformOrigin = 'top left'
      host.style.transform = theme === 'light' ? 'scale(0.85)' : 'none'
      await app.restoreContent(
        '完成截图\r\n![首页](./shots/image.png)\r\nsource.ts:9\r\nselectable text\r\n> '
      )
    }, theme)
    const image = page.locator('.terminal-inline-image img')
    await image.waitFor({ timeout: 2500 })
    const path = page.locator('.xterm-rows > div').filter({ hasText: './shots/image.png' })
    const code = page.locator('.xterm-rows > div').filter({ hasText: 'source.ts' })
    const [before, box, after] = await Promise.all([
      path.boundingBox(),
      image.boundingBox(),
      code.boundingBox()
    ])
    expect(box!.height).toBeGreaterThan(40)
    expect(box!.y).toBeGreaterThanOrEqual(before!.y + before!.height - 1)
    expect(after!.y).toBeGreaterThanOrEqual(box!.y + box!.height - 1)
    await page.locator('#terminal').screenshot({ path: join(directory, theme + '-inline.png') })
    await page.mouse.move(after!.x + 20, after!.y + after!.height / 2)
    const hover = page.locator('.terminal-code-preview')
    await hover.locator('[data-current] .hljs-keyword').waitFor({ timeout: 3000 })
    expect(await hover.locator('[data-current]').textContent()).toContain('const language')
    await page.locator('#terminal').screenshot({ path: join(directory, theme + '.png') })
    await page.keyboard.press('Escape')
    await hover.waitFor({ state: 'hidden', timeout: 1000 })
    await image.click()
    await page.locator('dialog img').waitFor({ timeout: 1000 })
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({ state: 'hidden', timeout: 1000 })
    const row = page.locator('.xterm-rows > div').filter({ hasText: 'selectable text' })
    const bounds = (await row.boundingBox())!
    await page.mouse.move(bounds.x + 1, bounds.y + bounds.height / 2)
    await page.mouse.down()
    await page.mouse.move(bounds.x + 56, bounds.y + bounds.height / 2, { steps: 4 })
    await page.mouse.up()
    const selected = await page
      .locator('.xterm-selection > div')
      .first()
      .boundingBox({ timeout: 1500 })
    expect(Math.abs(selected!.y - bounds.y)).toBeLessThan(1)
    await page.evaluate(() => window.terminalPresentationFixture.restoreContent('new output'))
    await image.waitFor({ state: 'hidden', timeout: 1500 })
    await page.evaluate(() => window.terminalPresentationFixture.dispose())
  },
  15000
)

it('keeps the requested source line visible in a short viewport', async () => {
  const page = fixture.page
  await page.goto(fixture.baseUrl + 'tests/fixtures/terminalSurfacePresentation.html')
  await page.waitForFunction(() => Boolean(window.terminalPresentationFixture))
  await page.evaluate(async () => {
    const app = window.terminalPresentationFixture
    app.mount({ previews: true, width: 400, height: 200 })
    await app.restoreContent('before\r\n'.repeat(4) + './source.ts:9\r\n> ')
  })
  const rows = await page.evaluate(() => window.terminalPresentationFixture.state().dimensions.rows)
  const screen = (await page.locator('.xterm-screen').boundingBox())!
  await page.mouse.move(screen.x + 18, screen.y + (4.5 * screen.height) / rows)
  const panel = page.locator('.terminal-code-preview')
  const current = (await panel.locator('[data-current]').boundingBox({ timeout: 3000 }))!
  const box = (await panel.boundingBox())!
  expect(
    await panel.locator('strong').evaluate((label) => {
      const text = document.createTreeWalker(label, NodeFilter.SHOW_TEXT).nextNode()!
      const range = document.createRange()
      range.setStart(text, 0)
      range.setEnd(text, 1)
      const first = range.getBoundingClientRect().x
      range.setStart(text, 2)
      range.setEnd(text, 3)
      return first < range.getBoundingClientRect().x
    })
  ).toBe(true)
  expect(current.y).toBeGreaterThan(box.y)
  expect(current.y + current.height).toBeLessThanOrEqual(box.y + box.height)
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('retries a path when the result follows a command mentioning a missing file', async () => {
  const page = fixture.page
  await page.goto(fixture.baseUrl + 'tests/fixtures/terminalSurfacePresentation.html')
  await page.waitForFunction(() => Boolean(window.terminalPresentationFixture))
  await page.evaluate(async () => {
    const app = window.terminalPresentationFixture
    app.mount({ previews: true })
    await app.restoreContent('save ./new-image.png\r\n')
  })
  await page.locator('#terminal[data-attempted]').waitFor({ timeout: 2000 })
  await page.evaluate(() =>
    window.terminalPresentationFixture.appendOutput('saved ./new-image.png\r\n> ')
  )
  const image = page.locator('.terminal-inline-image img')
  await image.waitFor({ timeout: 2000 })
  const result = await page.locator('.xterm-rows > div').filter({ hasText: 'saved' }).boundingBox()
  expect((await image.boundingBox())!.y).toBeGreaterThan(result!.y + result!.height)
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('anchors the preview at the end of the path when a TUI repaints wrapped rows in place', async () => {
  const page = fixture.page
  await page.goto(fixture.baseUrl + 'tests/fixtures/terminalSurfacePresentation.html')
  await page.waitForFunction(() => Boolean(window.terminalPresentationFixture))
  await page.evaluate(async () => {
    const app = window.terminalPresentationFixture
    app.mount({ previews: true })
    const { columns, rows } = app.state().dimensions
    await app.restoreContent(' '.repeat(columns * rows) + '\x1b[2;1H./image.png\x1b[3;1Hnext row')
  })
  const image = page.locator('.terminal-inline-image img')
  await image.waitFor({ timeout: 2000 })
  const next = page.locator('.xterm-rows > div').filter({ hasText: 'next row' })
  const thumbnail = (await image.boundingBox())!
  expect((await next.boundingBox())!.y).toBeGreaterThanOrEqual(thumbnail.y + thumbnail.height)
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('reveals a match above image overflow and returns to the prompt when closing search', async () => {
  const page = fixture.page
  await page.goto(fixture.baseUrl + 'tests/fixtures/terminalSurfacePresentation.html')
  await page.waitForFunction(() => Boolean(window.terminalPresentationFixture))
  await page.evaluate(async () => {
    const app = window.terminalPresentationFixture
    app.mount({ previews: true })
    const { rows } = app.state().dimensions
    await app.restoreContent('needle\r\n./image.png\r\n' + 'text\r\n'.repeat(rows - 3) + 'prompt')
  })
  await page.locator('.terminal-inline-image img').waitFor({ timeout: 2000 })
  const screen = (await page.locator('.xterm-screen').boundingBox())!
  const row = page.locator('.xterm-rows > div').filter({ hasText: 'needle' })
  expect((await row.boundingBox())!.y).toBeLessThan(screen.y)
  await page.evaluate(() => window.terminalPresentationFixture.search('needle'))
  await page.locator('.xterm-selection > div').first().waitFor({ timeout: 2000 })
  expect((await row.boundingBox())!.y).toBeGreaterThanOrEqual(screen.y)
  await page.evaluate(() => window.terminalPresentationFixture.search(''))
  await page.locator('.xterm-selection > div').first().waitFor({ state: 'hidden', timeout: 2000 })
  const prompt = (await page
    .locator('.xterm-rows > div')
    .filter({ hasText: 'prompt' })
    .boundingBox())!
  expect(prompt.y + prompt.height).toBeLessThanOrEqual(screen.y + screen.height + 1)
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('tracks soft-wrapped image paths through live output, scrollback and full screen redraws', async () => {
  const page = fixture.page
  await page.goto(fixture.baseUrl + 'tests/fixtures/terminalSurfacePresentation.html')
  await page.waitForFunction(() => Boolean(window.terminalPresentationFixture))
  await page.evaluate(async () => {
    const app = window.terminalPresentationFixture
    app.mount({ previews: true, width: 416 })
    await app.restoreContent(
      'history\r\n'.repeat(30) +
        './' +
        'folder/'.repeat(8) +
        'image.png\r\n' +
        'below\r\n'.repeat(3)
    )
  })
  const image = page.locator('.terminal-inline-image img')
  await image.waitFor({ timeout: 3000 })
  const first = (await image.boundingBox())!
  await page.evaluate(() => window.terminalPresentationFixture.appendOutput('another line\r\n'))
  await page.waitForFunction(
    (y) => document.querySelector('.terminal-inline-image img')!.getBoundingClientRect().y < y - 5,
    first.y,
    { timeout: 2000 }
  )
  const second = (await image.boundingBox())!
  await page.mouse.move(300, 240)
  await page.mouse.wheel(0, -42)
  await page.waitForFunction(
    (y) =>
      (document.querySelector('.terminal-inline-image img')?.getBoundingClientRect().y ?? 0) >
      y + 5,
    second.y,
    { timeout: 2000 }
  )
  await page.evaluate(() =>
    window.terminalPresentationFixture.appendOutput('\x1b[?1049h\x1b[H\x1b[2Jalternate screen')
  )
  await image.waitFor({ state: 'hidden', timeout: 2000 })
  await page.evaluate(() =>
    window.terminalPresentationFixture.appendOutput('\x1b[H\x1b[2K./image.png\r\nvisible')
  )
  await image.waitFor({ timeout: 2000 })
  await page.evaluate(() =>
    window.terminalPresentationFixture.appendOutput('\x1b[H\x1b[2Jnew frame')
  )
  await image.waitFor({ state: 'hidden', timeout: 2000 })
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
}, 15000)
