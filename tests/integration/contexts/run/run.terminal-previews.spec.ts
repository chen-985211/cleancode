import { join } from 'node:path'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import type {} from '../../../fixtures/terminalSurfacePresentation'

const directory = join('test-results', 'terminal-previews')
const fixture = useElectronComponentWindow(undefined, {
  directory,
  scope: 'Terminal path previews, inline layout, selection, hover, zoom and redraw'
})

// Keep Vite's cold module load outside the interaction deadline and give
// every test a fresh document, including a fresh terminal registry.
beforeEach(async () => {
  const page = fixture.page
  // Navigation retains the pointer. Enter the terminal only after it is ready.
  await page.mouse.move(0, 0)
  await page.goto(fixture.baseUrl + 'tests/fixtures/terminalSurfacePresentation.html')
  await page.waitForFunction(() => Boolean(window.terminalPresentationFixture))
})

async function mountLinks(output: string, size = { width: 616, height: 580 }) {
  const page = fixture.page
  await page.evaluate(
    async ({ output, size }) => {
      const app = window.terminalPresentationFixture
      app.mount({ previews: true, ...size })
      await app.restoreContent(output)
    },
    { output, size }
  )
  // Buffer restoration finishes before xterm has presented its first interactive frame.
  await page.locator('#terminal[data-terminal-content-ready="true"]').waitFor()
  return page
}

async function hoverCell(column: number, row: number) {
  const screen = fixture.page.locator('#terminal[data-terminal-content-ready="true"] .xterm-screen')
  const position = await screen.evaluate(
    (element, { column, row }) => {
      const { columns, rows } = window.terminalPresentationFixture.state().dimensions
      const screen = element.getBoundingClientRect()
      // Inline images shift DOM rows below them without changing the terminal grid.
      const line = element.querySelectorAll('.xterm-rows > div')[row]?.getBoundingClientRect()
      return {
        x: ((column + 0.5) * screen.width) / columns,
        y: line ? line.top - screen.top + line.height / 2 : ((row + 0.5) * screen.height) / rows
      }
    },
    { column, row }
  )
  await screen.hover({ position })
}

it.each(['restore', 'output'] as const)(
  'reserves slow and queued thumbnails from the first visible row during %s',
  async (source) => {
    const page = fixture.page
    const release = await page.evaluateHandle(() => window.terminalPresentationFixture.holdImages())
    const terminal = page.locator('#terminal[data-terminal-content-ready="true"]')
    const text = './image.png\r\n./wide-image.png\r\n./third-image.png\r\nreading marker'
    await page.evaluate(
      async ({ source, text }) => {
        const app = window.terminalPresentationFixture
        app.mount({ previews: true, width: 616, height: 700, restoreAfterRendererReady: true })
        await app.restoreContent(source === 'output' ? '' : text)
      },
      { source, text }
    )
    await terminal.waitFor()
    if (source === 'output') {
      await page.evaluate((data) => window.terminalPresentationFixture.appendOutput(data), text)
    }
    await page.locator('#terminal[data-image-requests]').waitFor()
    const marker = terminal.locator('.xterm-rows > div').filter({ hasText: 'reading marker' })
    const before = await marker.evaluateAll((rows) =>
      rows.map((row) => row.getBoundingClientRect().y)
    )
    expect(JSON.parse((await terminal.getAttribute('data-image-requests'))!)).toHaveLength(2)
    expect(await terminal.locator('.terminal-inline-image').count()).toBe(0)
    await release.evaluate((resume) => resume())
    await release.dispose()
    await terminal.locator('.terminal-inline-image img').nth(2).waitFor()
    const after = (await marker.boundingBox())!.y
    expect(before).toEqual([after])
  }
)

it('keeps the live grid and input through image rendering, then fits a real resize', async () => {
  const page = fixture.page
  await page.evaluate(async () => {
    const app = window.terminalPresentationFixture
    app.mount({ previews: true, width: 616, height: 460, restoreAfterRendererReady: true })
    await app.restoreContent('plain text\r\n')
  })
  const terminal = page.locator('#terminal[data-terminal-content-ready="true"]')
  await terminal.waitFor()
  const grid = () => page.evaluate(() => window.terminalPresentationFixture.state().dimensions)
  const before = await grid()
  const release = await page.evaluateHandle(() => window.terminalPresentationFixture.holdImages())
  await page.evaluate(() =>
    window.terminalPresentationFixture.appendOutput('./image.png\r\nprompt')
  )
  await page.locator('#terminal[data-image-requests]').waitFor()
  await terminal.locator('textarea').focus()
  await page.keyboard.type('x')
  expect(await page.evaluate(() => window.terminalPresentationFixture.state().responses)).toContain(
    'x'
  )
  expect(await grid()).toEqual(before)
  await release.evaluate((resume) => resume())
  await release.dispose()
  await terminal.locator('.terminal-inline-image img').waitFor()
  expect(await grid()).toEqual(before)
  await terminal.evaluate((el) => (el.style.width = '460px'))
  await page.waitForFunction(
    (cols) => window.terminalPresentationFixture.state().dimensions.columns < cols,
    before.columns
  )
  await terminal.locator('.terminal-inline-image img').waitFor()
})

it('keeps the accelerated text grid when a cold snapshot refers to a missing image', async () => {
  const page = fixture.page
  await page.evaluate(async () => {
    const app = window.terminalPresentationFixture
    app.mount({ previews: true, restoreAfterRendererReady: true })
    await app.restoreContent('./unknown.png\r\nprompt')
  })
  const terminal = page.locator(
    '#terminal[data-terminal-content-ready="true"][data-image-requests]'
  )
  await terminal.waitFor()
  expect(await terminal.getAttribute('data-terminal-renderer')).toBe('webgl')
  expect(await terminal.locator('.terminal-inline-image').count()).toBe(0)
})

it('reclaims a failed decode without leaving an empty button or repeatedly loading it', async () => {
  const page = fixture.page
  const release = await page.evaluateHandle(() => window.terminalPresentationFixture.holdImages())
  await mountLinks('./broken-image.png\r\nprompt')
  const terminal = page.locator('#terminal[data-image-requests]')
  const prompt = terminal.locator('.xterm-rows > div').filter({ hasText: 'prompt' })
  const reserved = (await prompt.boundingBox())!.y
  await release.evaluate((resume) => resume())
  await release.dispose()
  await expect.poll(async () => (await prompt.boundingBox())!.y).toBeLessThan(reserved)
  expect(await terminal.locator('.terminal-inline-image').count()).toBe(0)
  expect(JSON.parse((await terminal.getAttribute('data-image-requests'))!)).toEqual([
    './broken-image.png'
  ])
})

it('discards the first pending reads on a switch and never inserts old pixels into a new view', async () => {
  const page = fixture.page
  const release = await page.evaluateHandle(() => window.terminalPresentationFixture.holdImages())
  await mountLinks('./a-image.png\r\n./b-image.png\r\nold marker')
  await page.locator('#terminal[data-image-requests]').waitFor()
  await page.evaluate(async () => {
    const app = window.terminalPresentationFixture
    app.mount({ previews: true, generation: 2 })
    await app.restoreContent('./third-image.png\r\nnew marker')
  })
  const next = page.locator('#terminal[data-image-requests][data-terminal-content-ready="true"]')
  await next.waitFor()
  const marker = next.locator('.xterm-rows > div').filter({ hasText: 'new marker' })
  const before = (await marker.boundingBox())!.y
  await release.evaluate((resume) => resume())
  await release.dispose()
  const images = next.locator('.terminal-inline-image img')
  await images.first().waitFor()
  expect(await images.evaluateAll((nodes) => nodes.map((el) => el.getAttribute('alt')))).toEqual([
    './third-image.png'
  ])
  expect((await marker.boundingBox())!.y).toBe(before)
})

it.each([
  { visit: 'live', scroll: 0 },
  { visit: 'live', scroll: -32 },
  { visit: 'parked', scroll: -32 },
  { visit: 'rebuilt', scroll: -32 }
])(
  'keeps the reading position while returning images reload ($visit, $scroll)',
  async ({ visit, scroll }) => {
    const page = fixture.page
    await page.evaluate(async () => {
      const app = window.terminalPresentationFixture
      app.mount({ previews: true })
      const { rows } = app.state().dimensions
      const lines = Array.from({ length: rows }, (_, i) => 'log ' + i)
      lines[rows - 8] = 'reading marker'
      lines[rows - 6] = './image.png'
      await app.restoreContent(lines.join('\r\n'))
    })
    const terminal = page.locator('#terminal[data-terminal-content-ready="true"]')
    const image = terminal.locator('.terminal-inline-image img')
    const marker = terminal.locator('.xterm-rows > div').filter({ hasText: 'reading marker' })
    await image.waitFor()
    if (scroll) await terminal.locator('.xterm-screen').dispatchEvent('wheel', { deltaY: scroll })
    const before = (await marker.boundingBox())!.y
    const release = await page.evaluateHandle(() => window.terminalPresentationFixture.holdImages())
    const { retained, during, reused } = await page.evaluate(async (visit) => {
      const app = window.terminalPresentationFixture
      if (visit === 'rebuilt') app.unmount('evict')
      const result = app.mount({ previews: true, hot: visit === 'live' })
      if (!result.retained) await app.restore('unchanged')
      const during: (number | undefined)[] = []
      while (during.length < 3) {
        await new Promise(requestAnimationFrame)
        const host = document.querySelector('#terminal[data-terminal-content-ready="true"]')
        if (!host) continue
        const row = Array.from(host.querySelectorAll('.xterm-rows > div')).find((line) =>
          line.textContent?.includes('reading marker')
        )
        during.push(row?.getBoundingClientRect().y)
      }
      return { retained: result.retained, during, reused: result.reusedElement }
    }, visit)
    expect(retained).toBe(visit === 'live')
    expect(reused).toBe(visit !== 'rebuilt')
    await page.locator('#terminal[data-image-requests]').waitFor()
    const name = 'return-' + visit + '-' + Math.abs(scroll)
    await terminal.screenshot({ path: join(directory, name + '-pending.png') })
    await release.evaluate((resume) => resume())
    await release.dispose()
    await image.waitFor()
    const after = (await marker.boundingBox())!.y
    await terminal.screenshot({ path: join(directory, name + '-loaded.png') })
    expect([...during, after]).toEqual([before, before, before, before])
    await page.evaluate(() => window.terminalPresentationFixture.dispose())
  }
)

it('reserves queued images through another switch without exposing the old previews', async () => {
  const size = { width: 616, height: 580 }
  const page = await mountLinks('./a-image.png\r\n./b-image.png\r\n./c-image.png\r\nprompt', size)
  const images = page.locator('#terminal .terminal-inline-image')
  const prompt = page.locator('#terminal .xterm-rows > div').filter({ hasText: 'prompt' })
  await images.nth(2).waitFor()
  const before = (await prompt.boundingBox())!.y
  const release = await page.evaluateHandle(() => window.terminalPresentationFixture.holdImages())
  for (let visit = 0; visit < 2; visit++) {
    await page.evaluate((size) => {
      window.terminalPresentationFixture.mount({ previews: true, hot: true, ...size })
    }, size)
    const requests = await page
      .locator('#terminal[data-image-requests]')
      .getAttribute('data-image-requests')
    expect(JSON.parse(requests!)).toHaveLength(2)
    expect(await images.count()).toBe(0)
    expect((await prompt.boundingBox())!.y).toBe(before)
  }
  await release.evaluate((resume) => resume())
  await release.dispose()
  await images.nth(2).waitFor()
  expect((await prompt.boundingBox())!.y).toBe(before)
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('removes reserved space if the new view cannot read the image', async () => {
  const page = await mountLinks('./image.png\r\nprompt', { width: 800, height: 360 })
  await page.locator('.terminal-inline-image').waitFor()
  const prompt = page.locator('#terminal .xterm-rows > div').filter({ hasText: 'prompt' })
  const before = (await prompt.boundingBox())!.y
  const release = await page.evaluateHandle(() => window.terminalPresentationFixture.holdImages())
  const result = await page.evaluate(() =>
    window.terminalPresentationFixture.mount({ previews: true, hot: true })
  )
  expect(result.retained).toBe(true)
  await page.locator('#terminal[data-image-requests]').waitFor()
  expect((await prompt.boundingBox())!.y).toBe(before)
  await release.evaluate((resume) => resume(false))
  await release.dispose()
  await expect.poll(async () => (await prompt.boundingBox())!.y).toBeLessThan(before)
  expect(await page.locator('.terminal-inline-image').count()).toBe(0)
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it.each(['light', 'dark'])(
  'fits the hover surface to the image without padding or a border (%s)',
  async (theme) => {
    await fixture.page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme
    }, theme)
    const page = await mountLinks('Viewed image ./image.png\r\n> ')
    await page.locator('.terminal-inline-image img').waitFor({ timeout: 2500 })
    await hoverCell('Viewed image ./'.length, 0)
    const panel = page.locator('.terminal-image-preview')
    const image = panel.locator('img')
    await image.waitFor({ timeout: 2000 })
    await page
      .locator('#terminal')
      .screenshot({ path: join(directory, theme + '-image-hover.png') })
    const bounds = (await image.boundingBox())!
    expect(await panel.boundingBox()).toEqual(bounds)
    expect(bounds.width / bounds.height).toBeCloseTo(2, 2)
    expect(await panel.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      'rgba(0, 0, 0, 0)'
    )
    await page.evaluate(() => window.terminalPresentationFixture.dispose())
  }
)

it.each(['source.ts:9', './image.png'])(
  'dismisses the hover on %s when only the image overflow scrolls',
  async (target) => {
    const page = await mountLinks('')
    await page.evaluate(async (target) => {
      const app = window.terminalPresentationFixture
      const { rows } = app.state().dimensions
      const lines = Array.from({ length: rows }, (_, index) => 'output ' + index)
      lines[rows - 7] = target
      if (target !== './image.png') lines[rows - 6] = './image.png'
      await app.restoreContent(lines.join('\r\n'))
    }, target)
    const image = page.locator(
      '#terminal[data-terminal-content-ready="true"] .terminal-inline-image img'
    )
    await image.waitFor({ timeout: 2500 })
    const path = (await page
      .locator('.xterm-rows > div')
      .filter({ hasText: target })
      .boundingBox())!
    await page.mouse.move(path.x + 12, path.y + path.height / 2)
    const panel = page.locator('.terminal-image-preview,.terminal-code-preview')
    await panel.waitFor({ timeout: 2500 })
    const original = (await image.boundingBox())!
    await page.locator('.xterm-screen').dispatchEvent('wheel', { deltaY: -32, deltaMode: 0 })
    expect((await image.boundingBox())!.y).toBeGreaterThan(original.y + 20)
    expect(await panel.count()).toBe(0)
    await page.evaluate(() => window.terminalPresentationFixture.dispose())
  }
)

it('scrolls forward when dragging a selection below the viewport with an image in history', async () => {
  const page = await mountLinks(
    'history\r\n'.repeat(50) + './image.png\r\n' + 'after image\r\n'.repeat(12) + 'end marker'
  )
  const image = page.locator('.terminal-inline-image img')
  await image.waitFor({ timeout: 2500 })
  const screen = (await page.locator('.xterm-screen').boundingBox())!
  const end = page.locator('.xterm-rows > div').filter({ hasText: 'end marker' })
  await end.waitFor({ timeout: 2000 })
  await page.mouse.move(screen.x + 25, screen.y + 125)
  await page.mouse.wheel(0, -36)
  await end.waitFor({ state: 'detached', timeout: 2000 })
  expect(await image.count()).toBe(1)
  await page.mouse.down()
  try {
    await page.mouse.move(screen.x + 100, screen.y + screen.height + 36, { steps: 4 })
    await page.locator('.xterm-selection > div').first().waitFor({ timeout: 2000 })
    await end.waitFor({ timeout: 2000 })
  } finally {
    await page.mouse.up()
  }
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('uses the OSC 8 destination for inline images and hover, even for a non-path label', async () => {
  // Decode the second image first to check that keyboard order follows the log.
  const release = await fixture.page.evaluateHandle(() =>
    window.terminalPresentationFixture.holdImages('/work/my shots/image.png')
  )
  const page = await mountLinks(
    'Viewed image \x1b]8;;file:///work/my%20shots/image.png\x07branch-workspace.png\x1b]8;;\x07\r\n' +
      '\x1b]8;;./shots/image.png\x1b\\查看截图\x1b]8;;\x1b\\\r\n> '
  )
  const images = page.locator('.terminal-inline-image img')
  const second = page.locator('.terminal-inline-image:has(img[alt="./shots/image.png"])')
  await second.focus()
  const top = (await second.boundingBox())!.y
  await release.evaluate((resume) => resume())
  await release.dispose()
  await images.nth(1).waitFor({ timeout: 2500 })
  expect(
    await images.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('alt')))
  ).toEqual(['/work/my shots/image.png', './shots/image.png'])
  expect(await second.evaluate((button) => button.matches(':focus'))).toBe(true)
  expect((await second.boundingBox())!.y).toBe(top)
  const label = page.locator('.xterm-rows > div').filter({ hasText: 'branch-workspace.png' })
  const bounds = (await label.boundingBox())!
  await page.mouse.move(bounds.x + 145, bounds.y + bounds.height / 2)
  const hover = page.locator('.terminal-image-preview img')
  await hover.waitFor({ timeout: 2500 })
  expect(await hover.getAttribute('src')).toBe(await images.first().getAttribute('src'))
  await page.keyboard.press('Escape')
  await hover.waitFor({ state: 'hidden', timeout: 1500 })
  await page.mouse.move(20, 20)
  const caption = (await page
    .locator('.xterm-rows > div')
    .filter({ hasText: '查看截图' })
    .boundingBox())!
  await page.mouse.move(caption.x + 12, caption.y + caption.height / 2)
  await hover.waitFor({ timeout: 2500 })
  expect(await hover.getAttribute('src')).toBe(await images.nth(1).getAttribute('src'))
  await page.mouse.move(20, 20)
  await hover.waitFor({ state: 'hidden', timeout: 1500 })
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('does not read a local lookalike when the link is remote, unsupported or invalid', async () => {
  const page = await mountLinks(
    [
      'https://site/image.png',
      'file://server/share/image.png',
      'file:///bad%ZZ.png',
      'javascript:alert(1)',
      'file:///work/text.txt'
    ]
      .map((uri) => '\x1b]8;;' + uri + '\x07image.png\x1b]8;;\x07\r\n')
      .join('') + './ok/image.png'
  )
  await page.locator('.terminal-inline-image img[alt="./ok/image.png"]').waitFor({ timeout: 2500 })
  expect(
    JSON.parse((await page.locator('#terminal').getAttribute('data-image-requests'))!)
  ).toEqual(['./ok/image.png'])
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('merges a repeated OSC destination on a hard wrap without duplicating a completed link', async () => {
  const link = (label: string) => '\x1b]8;;./test-results/image.png\x07' + label + '\x1b]8;;\x07'
  const page = await mountLinks(
    'Screenshot ' +
      link('test-') +
      '\r\n  ' +
      link('results/image.png') +
      '\r\n' +
      link('image.png')
  )
  const images = page.locator('.terminal-inline-image img')
  await images.nth(1).waitFor({ timeout: 2500 })
  const list = JSON.parse((await page.locator('#terminal').getAttribute('data-image-requests'))!)
  expect(list).toEqual(['./test-results/image.png', './test-results/image.png'])
  const row = (await page
    .locator('.xterm-rows > div')
    .filter({ hasText: 'results/image.png' })
    .boundingBox())!
  expect((await images.first().boundingBox())!.y).toBeGreaterThan(row.y)
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('preserves separate paths after sentence punctuation and declines ambiguous short labels', async () => {
  const page = await mountLinks(
    'Viewed image image.png\r\nSaved.\r\n./first/image.png\r\n./other/image.png'
  )
  const images = page.locator('.terminal-inline-image img')
  await images.nth(1).waitFor({ timeout: 2500 })
  const list = JSON.parse((await page.locator('#terminal').getAttribute('data-image-requests'))!)
  expect(list).toEqual(['./first/image.png', './other/image.png'])
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('keeps a standalone short image name independent from the preceding message', async () => {
  const page = await mountLinks('Done.\r\nshot.png\r\nMore\r\nmy files\r\n./image.png')
  await page.locator('.terminal-inline-image img').waitFor({ timeout: 2000 })
  const list = JSON.parse((await page.locator('#terminal').getAttribute('data-image-requests'))!)
  expect(list).toEqual(['shot.png', './image.png'])
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it('joins indented filename and extension breaks and drops hover on redraw', async () => {
  const page = await mountLinks('Result ./gallery/ima\r\n  ge.p\r\n  ng\r\n> ')
  const image = page.locator('.terminal-inline-image img[alt="./gallery/image.png"]')
  await image.waitFor({ timeout: 2000 })
  // Inline images can switch renderers. Hover the path on the settled grid,
  // since resizing the temporary grid dismisses an in-progress preview.
  await hoverCell('Result ./'.length, 0)
  const preview = page.locator('.terminal-image-preview')
  await preview.waitFor({ timeout: 2000 })
  await page.evaluate(() =>
    window.terminalPresentationFixture.appendOutput('\x1b[H\x1b[2Jnew output')
  )
  await preview.waitFor({ state: 'hidden', timeout: 2000 })
  await image.waitFor({ state: 'hidden', timeout: 2000 })
  await page.evaluate(() => window.terminalPresentationFixture.dispose())
})

it.each([0.8, 1, 1.25])(
  'resolves the Viewed image basename and both parts of a path split by Codex at scale %s',
  async (scale) => {
    const page = await mountLinks(
      'Viewed image branch-workspace.png\r\n\r\n查看测试卡片截图 (test-\r\n  results/todo-drawer/branch-workspace.png)\r\n> '
    )
    await page.locator('#terminal').evaluate((host, scale) => {
      host.style.transformOrigin = 'top left'
      host.style.transform = 'scale(' + scale + ')'
    }, scale)
    const target = 'test-results/todo-drawer/branch-workspace.png'
    const images = page.locator('.terminal-inline-image img')
    await images.nth(1).waitFor({ timeout: 2500 })
    expect(await images.count()).toBe(2)
    for (const index of [0, 1]) expect(await images.nth(index).getAttribute('alt')).toBe(target)
    const preview = page.locator('.terminal-image-preview img')
    for (const [column, row] of [
      [18, 0], // branch-workspace.png
      [20, 2], // test- follows eight double-width characters and " ("
      [5, 3] // results/
    ] as const) {
      await hoverCell(column, row)
      await preview.waitFor({ timeout: 2000 })
      expect(await preview.getAttribute('alt')).toBe(target)
      await page.mouse.move(20, 20)
      await preview.waitFor({ state: 'hidden', timeout: 1500 })
    }
    await page.evaluate(() => window.terminalPresentationFixture.dispose())
  }
)

it.each(['dark', 'light'])(
  'shows an inline screenshot between selectable lines and hovers a highlighted code location (%s)',
  async (theme) => {
    const page = fixture.page
    page.setDefaultTimeout(3000)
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
  const page = await mountLinks('before\r\n'.repeat(4) + './source.ts:9\r\n> ', {
    width: 400,
    height: 200
  })
  await hoverCell(2, 4)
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
  const page = await mountLinks(
    'history\r\n'.repeat(30) + './' + 'folder/'.repeat(8) + 'image.png\r\n' + 'below\r\n'.repeat(3),
    { width: 416, height: 360 }
  )
  const image = page.locator('.terminal-inline-image img')

  // A redraw can replace the thumbnail between a visibility check and a separate boundingBox().
  async function waitForThumbnailY(range: { above?: number; below?: number }, timeout = 2000) {
    const sample = await page.waitForFunction(
      ({ above, below }) => {
        const images = document.querySelectorAll('.terminal-inline-image img')
        if (images.length !== 1 || !images[0].checkVisibility({ visibilityProperty: true })) return
        const { y, width, height } = images[0].getBoundingClientRect()
        if (width <= 0 || height <= 0) return
        if (above !== undefined && y >= above) return
        if (below !== undefined && y <= below) return
        return { y }
      },
      range,
      { timeout }
    )
    const position = await sample.jsonValue()
    await sample.dispose()
    assert(position)
    return position.y
  }

  const firstY = await waitForThumbnailY({}, 3000)
  await page.evaluate(() => window.terminalPresentationFixture.appendOutput('another line\r\n'))
  const secondY = await waitForThumbnailY({ above: firstY - 5 })
  await page.mouse.move(300, 240)
  await page.mouse.wheel(0, -42)
  await waitForThumbnailY({ below: secondY + 5 })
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
