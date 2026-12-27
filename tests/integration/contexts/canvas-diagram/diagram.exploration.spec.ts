// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { diagramKinds } from '../../../../src/contexts/canvas-diagram/application/CanvasDiagrams'
import { diagramSamples } from '../../../fixtures/contexts/canvas-diagram/diagramSamples'
import { join, resolve } from 'node:path'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
import { setElectronContentSize } from '../../../support/e2eWindow'
const directory = 'test-results/canvas-diagram'
const host = useElectronComponentWindow(undefined, {
  directory,
  scope:
    'Linked TS modules, two revisions and interactive diagram exploration in isolated React Flow. No Provider.'
})
beforeAll(() => assertElectronRunsInBackground(host.application))
async function toolLayout() {
  return host.page.locator('.diagram-panel').evaluate((panel) => {
    const tool = panel.getBoundingClientRect()
    const diagram = panel.closest('.canvas-diagram')!.getBoundingClientRect()
    return {
      above: tool.bottom <= diagram.top,
      beside: tool.right <= diagram.left || tool.left >= diagram.right,
      below: tool.top >= diagram.bottom,
      inside:
        tool.left >= 23 &&
        tool.top >= 23 &&
        tool.right <= innerWidth - 23 &&
        tool.bottom <= innerHeight - 23,
      height: tool.height,
      width: tool.width
    }
  })
}

it('floats tools above the drawing and uses the side as more room opens up', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 994, height: 695 })
  await page.goto(
    host.baseUrl +
      'tests/fixtures/presentation/canvasDiagram.html?kind=architecture&review&theme=light'
  )
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('图解工具').click()
  await expect.poll(toolLayout).toMatchObject({ above: true, inside: true })
  expect((await toolLayout()).height).toBeLessThanOrEqual(88)
  await page.screenshot({ path: join(directory, 'tools-compact.png'), scale: 'css' })
  await button('纸墨').click()
  await setElectronContentSize(host.application, { width: 1480, height: 695 })
  await expect.poll(toolLayout).toMatchObject({ beside: true, inside: true })
  expect(await page.getByRole('button', { name: /纸墨/ }).getAttribute('aria-pressed')).toBe('true')
  await page.screenshot({ path: join(directory, 'tools-side.png'), scale: 'css' })
  await page.keyboard.press('Escape')
  expect(await button('图解工具').evaluate((el) => el === document.activeElement)).toBe(true)
}, 15000)

it('moves the full panel across the MCP diagram on pan without zooming its controls', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 1450, height: 890 })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?dense&theme=light')
  await page.getByRole('button', { name: '图解工具' }).click()
  const pan = async (from: number, to: number) => {
    await page.mouse.move(8, from)
    await page.mouse.down()
    await page.mouse.move(8, to, { steps: 5 })
    await page.mouse.up()
  }
  await pan(100, 242)
  await expect.poll(toolLayout).toMatchObject({ above: true, inside: true })
  const full = await toolLayout()
  expect(full.height).toBeGreaterThan(200)
  await page.screenshot({ path: join(directory, 'tools-above.png'), scale: 'css' })
  await pan(560, 255)
  await expect.poll(toolLayout).toMatchObject({ below: true, inside: true })
  const drawing = page.locator('.canvas-diagram')
  const before = (await drawing.boundingBox())!
  await page.mouse.move(720, 200)
  await page.mouse.wheel(0, 160)
  await expect.poll(async () => (await drawing.boundingBox())!.width).toBeLessThan(before.width)
  await expect.poll(toolLayout).toMatchObject({ below: true, inside: true })
  expect((await toolLayout()).width).toBeCloseTo(full.width, 0)
}, 15000)

it('keeps wrapped controls accessible in a narrow dark window', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 550, height: 440 })
  await page.goto(
    host.baseUrl +
      'tests/fixtures/presentation/canvasDiagram.html?kind=architecture&review&theme=dark'
  )
  await page.getByRole('button', { name: 'Diagram tools' }).click()
  await expect.poll(toolLayout).toMatchObject({ above: true, inside: true })
  await page.getByRole('button', { name: 'Ink' }).click()
  const before = await toolLayout()
  await page.getByRole('button', { name: 'Compare revisions' }).click()
  await page.getByText(/原调度器/).waitFor()
  expect(await toolLayout()).toEqual(before)
  const panel = page.locator('.diagram-panel')
  await panel.hover()
  await page.mouse.wheel(0, 220)
  await expect.poll(() => panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect.poll(toolLayout).toMatchObject({ above: true, inside: true })
  await page.screenshot({ path: join(directory, 'tools-narrow.png'), scale: 'css' })
  await page.getByRole('button', { name: 'Close tools' }).click()
  expect(await page.locator('.diagram-panel').count()).toBe(0)
})

it('keeps long import reports separate, grouped and searchable without resizing the toolbar', async () => {
  const { page } = host
  const base = 'src/contexts/agent/application/use-cases/'
  const names = [
    'AgentSessionService',
    'Run',
    'Missing',
    'provider/index',
    'client/index',
    ...Array.from({ length: 15 }, (_, i) => 'Coordinator' + i)
  ]
  const paths = names.map((name) => base + name + '.ts')
  const content = diagramSamples(false).architecture
  const nodes = names.map((name, i) => ({
    ...(content.nodes[i] ?? { id: name, label: name, parentId: 'run' }),
    source: { path: paths[i] }
  }))
  const sources = Object.fromEntries(paths.map((path) => [path, '']))
  sources[paths[0]!] = names
    .slice(1)
    .map((name) => "import './" + name + "'")
    .join('\n')
  delete sources[paths[2]!]
  await page.addInitScript(
    (reviewSample) => {
      if (new URLSearchParams(location.search).has('imports'))
        Object.assign(window, { reviewSample })
    },
    {
      diagram: { ...content, nodes },
      sources
    }
  )
  await setElectronContentSize(host.application, { width: 994, height: 695 })
  await page.goto(
    host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?imports&theme=light'
  )
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
  await button('图解工具').click()
  await expect.poll(toolLayout).toMatchObject({ above: true, inside: true })
  const before = await toolLayout()
  const trigger = button('核对静态依赖')
  await trigger.click()
  const report = page.getByRole('region', { name: /静态依赖|Static dependencies/ })
  await report.getByText(/已核对 19 个文件.*19 条依赖/).waitFor({ timeout: 3000 })
  expect(await toolLayout()).toEqual(before)
  const isolated = () =>
    report.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const bar = document.querySelector('.diagram-panel')!.getBoundingClientRect()
      const list = element.querySelector('.diagram-review-list')!
      return (
        box.left >= 23 &&
        box.right <= innerWidth - 23 &&
        box.top >= 23 &&
        box.bottom <= innerHeight - 23 &&
        (box.top >= bar.bottom ||
          box.bottom <= bar.top ||
          box.left >= bar.right ||
          box.right <= bar.left) &&
        element.scrollWidth <= element.clientWidth &&
        element.scrollHeight <= element.clientHeight &&
        list.scrollHeight > list.clientHeight &&
        list.scrollWidth <= list.clientWidth
      )
    })
  await expect.poll(isolated).toBe(true)
  expect(await button(/未画出\s*18/).getAttribute('aria-pressed')).toBe('true')
  expect(await report.getByText('AgentSessionService.ts', { exact: true }).count()).toBe(1)
  expect(await report.getByText('client/index.ts', { exact: true }).count()).toBe(1)
  await page.screenshot({ path: join(directory, 'review-many.png'), scale: 'css' })
  const list = report.locator('.diagram-review-list')
  await list.hover()
  await page.mouse.wheel(0, 180)
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  expect(await toolLayout()).toEqual(before)
  const search = report.getByRole('searchbox')
  await search.fill('absent')
  await report.getByText('没有匹配的文件').waitFor()
  await search.press('Escape')
  expect(await search.inputValue()).toBe('')
  await search.fill('CLIENT/index')
  expect(await report.getByText('provider/index.ts', { exact: true }).count()).toBe(0)
  await button('完整路径').click()
  await report.getByText(base + 'client/index.ts', { exact: true }).waitFor()
  await button(/图中已有\s*1/).click()
  await report.getByText(base + 'Run.ts', { exact: true }).waitFor()
  await page.keyboard.press('ArrowRight')
  await report.getByText(base + 'Missing.ts', { exact: true }).waitFor()
  await button('重新核对').click()
  await report.getByText('provider/index.ts', { exact: true }).waitFor()
  await setElectronContentSize(host.application, { width: 530, height: 510 })
  await expect.poll(isolated).toBe(true)
  await page.keyboard.press('Escape')
  expect(await report.count()).toBe(0)
  expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true)
  await page.keyboard.press('Escape')
  expect(await page.locator('.diagram-panel').count()).toBe(0)

  await setElectronContentSize(host.application, { width: 1100, height: 765 })
  await page.goto(
    host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?imports&theme=dark'
  )
  await button('Diagram tools').click()
  await button('Check imports').click()
  await report.getByText(/Files checked.*19/).waitFor()
  await expect.poll(isolated).toBe(true)
  expect(
    await report.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const drawing = element.closest('.canvas-diagram')!.getBoundingClientRect()
      return box.top >= drawing.bottom || box.bottom <= drawing.top
    })
  ).toBe(true)
  await page.screenshot({ path: join(directory, 'review-wide-dark.png'), scale: 'css' })
}, 15000)

it.each(['reduce', 'no-preference'] as const)(
  'compares versions, checks imports and steps through a bounded story with motion %s',
  async (reducedMotion) => {
    const { page } = host
    await setElectronContentSize(host.application, { width: 994, height: 695 })
    await page.emulateMedia({ reducedMotion })
    await page.goto(
      host.baseUrl +
        'tests/fixtures/presentation/canvasDiagram.html?kind=architecture&review&theme=light'
    )
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('图解工具').click()
    await expect.poll(toolLayout).toMatchObject({ above: true, inside: true })
    const before = await toolLayout()
    await button('对比上一版').click({ timeout: 3000 })
    await page.getByText(/原调度器/).waitFor()
    expect(await toolLayout()).toEqual(before)
    await button('核对静态依赖').click()
    const report = page.getByRole('region', { name: '静态依赖' })
    await report.getByText('run.ts', { exact: true }).waitFor({ timeout: 3000 })
    expect(await report.getByText('ui.ts', { exact: true }).count()).toBe(1)
    expect(await page.getByText(/原调度器/).count()).toBe(0)
    expect(await toolLayout()).toEqual(before)
    await page.screenshot({ path: join(directory, 'review-' + reducedMotion + '.png') })
    await button('播放讲解').click()
    await page.locator('.diagram-story').waitFor()
    await page
      .locator('.diagram-story')
      .getByText(/^2 \/ /)
      .waitFor({ timeout: 6500 })
    await button('暂停').click()
    await page.screenshot({ path: join(directory, 'story-' + reducedMotion + '.png') })
    await button('上一步').click()
    expect(await page.locator('.diagram-story').textContent()).toContain('1 / ')
    await page.keyboard.press('Escape')
    expect(await page.locator('.diagram-story').count()).toBe(0)
  },
  18000
)

it.each(['light', 'dark'])(
  'keeps the complete terminal workflow readable on the %s canvas',
  async (theme) => {
    const { page } = host
    await setElectronContentSize(host.application, { width: 1580, height: 820 })
    await page.goto(
      host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?workflow&theme=' + theme
    )
    const region = page.getByRole('region', { name: '终端工作流架构与数据流' })
    await expect.poll(() => region.locator('.diagram-shape').count()).toBe(8)
    await page.evaluate(() => document.fonts.ready)
    await region.screenshot({ path: join(directory, 'workflow-' + theme + '.png'), scale: 'css' })
    const styles = await region.locator('.diagram-connection').evaluateAll((links) =>
      links.map((el) => ({
        primary: el.getAttribute('data-primary') === 'true',
        color: getComputedStyle(el).stroke,
        width: parseFloat(getComputedStyle(el).strokeWidth)
      }))
    )
    const primary = styles.filter((stroke) => stroke.primary)
    const secondary = styles.filter((stroke) => !stroke.primary)
    expect(primary).toHaveLength(5)
    expect(new Set(styles.map((stroke) => stroke.color)).size).toBe(2)
    expect(Math.min(...primary.map((s) => s.width))).toBeGreaterThan(
      Math.max(...secondary.map((s) => s.width))
    )
  }
)

async function save(format: 'SVG' | 'PNG', name: string, keyboard = false) {
  const { page } = host
  const file = resolve(directory, name + '.' + format.toLowerCase())
  await host.application.evaluate(({ session }, path) => {
    session.defaultSession.once('will-download', (_event, item) => {
      item.setSavePath(path)
      item.once('done', (_event, state) => {
        ;(globalThis as { lastSaved?: string }).lastSaved = state
      })
    })
    ;(globalThis as { lastSaved?: string }).lastSaved = undefined
  }, file)
  const button = page.getByRole('button', { name: new RegExp('^(导出|Export) ' + format + '$') })
  if (keyboard) await button.press('Enter')
  else await button.click()
  expect(await page.getByRole('alert').allTextContents()).toEqual([])
  await expect
    .poll(() => host.application.evaluate(() => (globalThis as { lastSaved?: string }).lastSaved), {
      timeout: 5000
    })
    .toBe('completed')
  return readFile(file)
}

async function waitForIcon(id: string, moving: boolean) {
  await host.page.waitForFunction(
    ({ id, moving }) => {
      const icon = document.querySelector(`.diagram-shape[data-id="${id}"] svg`)
      if (!icon) return false
      const changed = [...icon.querySelectorAll('path,g')].some((part) => {
        const css = getComputedStyle(part)
        return (
          (css.transform !== 'none' && !new DOMMatrix(css.transform).isIdentity) ||
          Number(css.opacity) < 0.99 ||
          parseFloat(css.strokeDasharray) < 0.99
        )
      })
      return changed === moving
    },
    { id, moving },
    { timeout: 2500 }
  )
}

it.each(['reduce', 'no-preference'] as const)(
  'plays icons on hover, keyboard focus and successive story steps including self calls with motion %s',
  async (reducedMotion) => {
    const { page } = host
    await page.emulateMedia({ reducedMotion })
    await setElectronContentSize(host.application, { width: 1100, height: 800 })
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?kind=sequence')
    const run = page.locator('.diagram-shape[data-id="run"]')
    const label = run.locator('strong')
    const initial = await label.boundingBox()
    await label.hover()
    await waitForIcon('run', true)
    expect(await label.boundingBox()).toEqual(initial)
    await waitForIcon('run', false)
    await page.mouse.move(5, 5)
    await page.locator('.diagram-shape[data-id="ui"]').press('ArrowRight')
    expect(await run.evaluate((el) => el === document.activeElement)).toBe(true)
    await waitForIcon('run', true)
    await waitForIcon('run', false)
    await page.getByRole('button', { name: '图解工具' }).click()
    const play = page.getByRole('button', { name: '播放讲解' })
    expect(await play.locator('svg[aria-hidden=true]').count()).toBe(1)
    await play.click()
    await page.getByRole('button', { name: '暂停' }).click()
    await waitForIcon('run', true)
    await waitForIcon('run', false)
    const next = page.getByRole('button', { name: '下一步' })
    await next.click()
    await waitForIcon('run', true)
    await next.click()
    await waitForIcon('pty', true)
    await waitForIcon('run', false)
    await page.keyboard.press('Escape')
    await waitForIcon('pty', false)
  },
  20000
)

it('keeps logos still and continues the same icon stroke across a system preference change', async () => {
  const { page } = host
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?brands')
  for (const id of ['web', 'primary']) {
    const logo = page.locator(`.diagram-shape[data-id="${id}"] .diagram-icon`)
    const idle = await logo.innerHTML()
    await logo.locator('..').hover()
    expect(await logo.innerHTML()).toBe(idle)
    expect(await logo.locator('svg').count()).toBe(0)
  }
  const auth = page.locator('.diagram-shape[data-id="auth"]')
  await auth.hover()
  await waitForIcon('auth', true)
  const stroke = await auth.locator('svg path').last().elementHandle()
  if (!stroke) throw new Error('Missing the animated checkmark on the authentication node')
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await waitForIcon('auth', false)
    expect(await stroke.evaluate((path) => path.isConnected)).toBe(true)
    await page.mouse.move(5, 5)
    await auth.hover()
    await waitForIcon('auth', true)
    await waitForIcon('auth', false)
  } finally {
    await stroke.dispose()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }
})

it('exports the resting vector while the pointer is animating a node', async () => {
  const { page } = host
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?kind=architecture')
  await page.getByRole('button', { name: '图解工具' }).click()
  const button = page.getByRole('button', { name: '导出 SVG' })
  expect(await button.locator('svg[aria-hidden=true]').count()).toBe(1)
  const resting = await save('SVG', 'icon-idle')
  await page.locator('.diagram-shape[data-id="run"]').hover()
  await waitForIcon('run', true)
  const animated = await save('SVG', 'icon-active', true)
  const icons = (data: Buffer) => data.toString().match(/<svg [^>]*viewBox="0 0 24 24".*?<\/svg>/g)
  expect(icons(resting)).toHaveLength(4)
  expect(icons(animated)).toEqual(icons(resting))
}, 15000)

it.each(['timeline', 'waterfall'])(
  'keeps nested %s labels readable at canvas zoom',
  async (kind) => {
    const { page } = host
    await setElectronContentSize(host.application, { width: 880, height: 620 })
    const theme = kind === 'timeline' ? 'light' : 'dark'
    await page.goto(
      host.baseUrl +
        'tests/fixtures/presentation/canvasDiagram.html?nestedSpans&kind=' +
        kind +
        '&theme=' +
        theme
    )
    const labels = page.locator('.diagram-link')
    await labels.first().waitFor()
    const separated = await labels.evaluateAll((els) => {
      const [a, b] = els.map((el) => el.getBoundingClientRect())
      return (
        els.length === 2 &&
        !!a &&
        !!b &&
        (a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)
      )
    })
    await page
      .getByRole('region')
      .screenshot({ path: join(directory, kind + '-nested.png'), scale: 'css' })
    expect(separated).toBe(true)
  }
)

it.each(['SVG', 'PNG'] as const)(
  'exports the full mind map leaf baselines to %s',
  async (format) => {
    const { page } = host
    await setElectronContentSize(host.application, { width: 880, height: 620 })
    const theme = format === 'PNG' ? 'dark' : 'light'
    await page.goto(
      host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?kind=mind-map&theme=' + theme
    )
    await page.getByRole('button', { name: /^(图解工具|Diagram tools)$/ }).click()
    const bytes = await save(format, 'mind-map-leaves')
    const mime = format === 'SVG' ? 'svg+xml' : 'png'
    const matches = await page.locator('.diagram-stage').evaluate(
      async (stage, url) => {
        const image = new Image()
        image.src = url
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(image, 0, 0)
        const scale = image.width / stage.clientWidth
        const pixel = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data
        return [...stage.querySelectorAll<HTMLElement>('.diagram-shape[data-depth="2"]')].map(
          (leaf) => {
            const css = getComputedStyle(leaf)
            ctx.fillStyle = css.borderBottomColor
            ctx.fillRect(0, 0, 1, 1)
            const expected = pixel(0, 0)
            // Measure from the bottom so the exported heading has no effect.
            const inset =
              stage.clientHeight -
              leaf.offsetTop -
              leaf.offsetHeight +
              parseFloat(css.borderBottomWidth) / 2
            return [0.1, 0.5, 0.9].every((part) => {
              const actual = pixel(
                (leaf.offsetLeft + leaf.offsetWidth * part) * scale,
                image.height - inset * scale
              )
              return actual.every((c, i) => Math.abs(c - expected[i]!) <= 2)
            })
          }
        )
      },
      'data:image/' + mime + ';base64,' + bytes.toString('base64')
    )
    expect(matches.length).toBeGreaterThan(0)
    expect(matches).not.toContain(false)
  }
)

it('keeps mind map leaf lines straight and continuous across presets', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 1080, height: 640 })
  await page.goto(
    host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?kind=mind-map&theme=light'
  )
  await page.getByRole('button', { name: '图解工具' }).click()
  for (const name of ['蓝图', '纸墨', '标准']) {
    await page.getByRole('button', { name, exact: true }).click()
    const leaf = await page
      .locator('.diagram-shape[data-depth="2"]')
      .first()
      .evaluate((el) => {
        const css = getComputedStyle(el)
        return {
          radius: css.borderBottomRightRadius,
          top: css.borderTopWidth,
          line: css.borderBottomWidth
        }
      })
    expect(leaf).toEqual({ radius: '0px', top: '0px', line: '2px' })
  }
})

it('exports the visible diagram without the inspector as standalone SVG and readable PNG', async () => {
  const { page } = host
  await page.goto(
    host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?kind=architecture&theme=light'
  )
  const tools = page.getByRole('button', { name: '图解工具' })
  await tools.click()
  await page.getByRole('button', { name: '蓝图' }).click()
  await page.screenshot({ path: join(directory, 'tools.png') })
  for (const format of ['SVG', 'PNG'] as const) {
    const bytes = await save(format, 'export')
    if (format === 'SVG') {
      const xml = bytes.toString()
      expect(xml).toContain('<svg')
      expect(xml).toContain('<text')
      expect(xml).toContain('调度器')
      // Generic symbols stay vector at every export resolution.
      expect(xml).not.toContain('<image')
      expect(xml.match(/<svg\b/g)!.length).toBeGreaterThanOrEqual(6)
      expect(xml).not.toMatch(/foreignObject|<script|图解工具|\/diagram-icons\//i)
    } else {
      expect(bytes.readUInt32BE(0)).toBe(0x89504e47)
      expect(bytes.readUInt32BE(16)).toBeGreaterThan(500)
    }
  }
  await page.keyboard.press('Escape')
  expect(await tools.evaluate((el) => el === document.activeElement)).toBe(true)
}, 25000)

it.each([...diagramKinds])(
  'preserves the %s notation in downloaded SVG',
  async (kind) => {
    const { page } = host
    await page.goto(
      host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?kind=' + kind + '&theme=light'
    )
    await page.getByRole('button', { name: '图解工具' }).click()
    const sample = diagramSamples(false)[kind]
    const xml = (await save('SVG', kind)).toString()
    expect(xml).toContain(sample.title)
    expect(xml).not.toMatch(/foreignObject|<script|图解工具|\/diagram-icons\/|NaN|undefined/i)
    const dimensions = await page.evaluate(async (data) => {
      const img = new Image()
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data)
      await img.decode()
      return [img.naturalWidth, img.naturalHeight]
    }, xml)
    expect(dimensions[0]).toBeGreaterThan(0)
    expect(dimensions[1]).toBeGreaterThan(0)
    if (kind === 'state') {
      expect(xml.match(/<circle\b/g)?.length ?? 0).toBeGreaterThanOrEqual(3)
      for (const n of sample.nodes)
        if (n.shape === 'end' || n.shape === 'start')
          expect(xml.includes('>' + n.label + '</text>')).toBe(false)
    }
    if (kind === 'sequence') expect(xml).toContain('>1</text>')
    if (kind === 'er') expect(xml).toContain('workspace_id')
  },
  12000
)

it('shows the selected downstream path on the workflow and only exports visible roles in paper style', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 1640, height: 860 })
  await page.goto(
    host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?workflow&theme=light'
  )
  const region = page.getByRole('region', { name: '终端工作流架构与数据流' })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.locator('[data-id="action"].diagram-shape').click()
  await button('查找路径').click()
  await page.locator('[data-id="pty"].diagram-shape').click()
  await page.getByText('经过 3 条关系').waitFor({ timeout: 3500 })
  expect(await region.locator('[data-linked="true"].diagram-connection').count()).toBe(3)
  expect(await region.locator('.diagram-trace [role="status"]').textContent()).toContain(
    '终端会话与 PTY'
  )
  await page.screenshot({ path: join(directory, 'workflow-path.png'), scale: 'css' })
  await button('图解工具').click()
  for (const [name, kind] of [
    ['蓝图', 'blueprint'],
    ['纸墨', 'paper']
  ] as const) {
    await button(name).click()
    await button('关闭工具').click()
    await page.mouse.move(1, 1)
    if (kind === 'paper') {
      const coversHeader = await region.evaluate(
        (root) =>
          getComputedStyle(root).backgroundColor !==
            getComputedStyle(root.querySelector('.diagram-stage')!).backgroundColor &&
          getComputedStyle(root.querySelector('.diagram-stage')!).backgroundColor ===
            getComputedStyle(root.querySelector('.diagram-tools')!).backgroundColor
      )
      expect(coversHeader).toBe(true)
    }
    await region.screenshot({ path: join(directory, 'workflow-' + kind + '.png'), scale: 'css' })
    await button('图解工具').click()
  }
  await button('客户端').click()
  const visible = (await save('SVG', 'filtered')).toString()
  expect(visible).toContain('画布操作')
  expect(visible).not.toContain('工作流调度器')
}, 18000)

it('retains initial and final state markers next to their proposed labels in the export', async () => {
  const { page } = host
  await page.goto(
    host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?kind=state&proposal&theme=light'
  )
  await page.getByRole('button', { name: '图解工具' }).click()
  const xml = (await save('SVG', 'state-proposed')).toString()
  expect(xml).not.toContain('NaN')
  expect(xml.match(/<circle\b/g)).toHaveLength(4)
  expect(xml).toContain('终态')
})
