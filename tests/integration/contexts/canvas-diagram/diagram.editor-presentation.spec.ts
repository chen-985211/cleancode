// @vitest-environment node
import type {} from '../../../fixtures/presentation/canvasDiagram'
import { diagramKinds } from '../../../../src/contexts/canvas-diagram/application/CanvasDiagrams'
import { diagramSamples } from '../../../fixtures/contexts/canvas-diagram/diagramSamples'
import { join } from 'node:path'
import brands from '../../../../src/contexts/canvas-diagram/presentation/diagramBrands.json'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
import { setElectronContentSize } from '../../../support/e2eWindow'

const directory = 'test-results/canvas-diagram'
const host = useElectronComponentWindow(undefined, {
  directory,
  scope:
    'React Flow with production DiagramNode, shell CSS and scoped test sessions. Light and dark, Chinese and English, zoom and narrow viewport. No external CLI.'
})
beforeAll(() => assertElectronRunsInBackground(host.application))

// The first catalog also loads the fixture from a cold Vite cache on each runner.
it.each(['svgl', 'lobe'] as const)(
  'decodes every bundled %s brand and alternate',
  async (set) => {
    const { page } = host
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?catalog=' + set)
    const icons = page.locator('.diagram-shape img')
    await icons.first().waitFor()
    const sources = await icons.evaluateAll((items) =>
      Promise.all(
        items.map(async (img) => {
          if (!(img instanceof HTMLImageElement)) throw new Error('Expected an image')
          await img.decode()
          return img.getAttribute('src')
        })
      )
    )
    const names = Object.keys(brands[set])
    if (set === 'svgl') names.push(...Object.values(brands.dark))
    expect(sources.sort()).toEqual(
      names.map((name) => '/diagram-icons/' + set + '/' + name + '.svg').sort()
    )
  },
  30_000
)

it.each(['light', 'dark'])(
  'highlights the implementation in the regular %s workspace editor',
  async (theme) => {
    const { page } = host
    const en = theme === 'dark'
    await setElectronContentSize(host.application, {
      width: en ? 1000 : 1740,
      height: en ? 636 : 750
    })
    await page.goto(
      host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?source&theme=' + theme
    )
    await page.getByRole('button', { name: 'Provider CLI' }).click()
    const link = page.getByRole('button', { name: /AgentProviderLaunchPlanFactory.ts:52–56/ })
    await link.click()
    const region = page.locator('#workspace-files-panel')
    const editor = region.getByRole('textbox', { name: /AgentProviderLaunchPlanFactory.ts/ })
    await editor.waitFor()
    await region.locator('.workspace-file-line[data-source-line] .hljs-attr').first().waitFor()
    expect(await link.isVisible()).toBe(true)
    expect(
      await editor.evaluate(
        (el: HTMLTextAreaElement) =>
          el === document.activeElement && el.selectionStart === el.selectionEnd
      )
    ).toBe(true)
    const check = await region.evaluate((el) => {
      const rows = Array.from(el.querySelectorAll('.workspace-file-line[data-source-line]'))
      const first = rows[0]!,
        last = rows.at(-1)!
      const scroll = el.querySelector('.workspace-file-editor__scroll')!
      const frame = scroll.getBoundingClientRect()
      const color = (element: Element) => getComputedStyle(element).backgroundColor
      return {
        lines: rows.map((row) => row.querySelector('[data-line]')!.getAttribute('data-line')),
        visible:
          first.getBoundingClientRect().top >= frame.top &&
          last.getBoundingClientRect().bottom <= frame.bottom,
        tint: color(first) !== color(last) && color(last) !== color(last.nextElementSibling!),
        fullWidth: Math.abs(first.getBoundingClientRect().width - scroll.clientWidth) < 1,
        rail: getComputedStyle(first).boxShadow !== 'none'
      }
    })
    await region.screenshot({
      path: join(directory, 'source-highlight-' + theme + '.png'),
      scale: 'css'
    })
    expect(check).toEqual({
      lines: ['52', '53', '54', '55', '56'],
      visible: true,
      tint: true,
      fullWidth: true,
      rail: true
    })
  }
)

it('keeps the highlight aligned with source text after two thousand unwrapped lines', async () => {
  const { page } = host
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?source&large')
  await page.getByRole('button', { name: 'Provider CLI' }).click()
  await page.getByRole('button', { name: /AgentProviderLaunchPlanFactory.ts:2100–2104/ }).click()
  const band = page.locator('.workspace-file-source-band')
  await band.waitFor()
  const offset = await band.evaluate((el) => {
    const text = el.parentElement!.querySelector('code')!.firstChild!
    const start = text.textContent!.indexOf('cleancodeMcp')
    const range = document.createRange()
    range.setStart(text, start)
    range.setEnd(text, start + 1)
    const glyph = range.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight)
    return Math.abs(glyph.y + glyph.height / 2 - (rect.y + lineHeight / 2))
  })
  expect(offset).toBeLessThan(2)
})

it('loads local diagram icons and swaps theme variants without moving any labels', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 910, height: 440 })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?brands')
  const cards = page.locator('.diagram-shape')
  await cards.first().waitFor()
  const labels = cards.locator('strong')
  const positions = () =>
    labels.evaluateAll((items) => items.map((el) => el.getBoundingClientRect().x))
  const before = await positions()
  for (const theme of ['light', 'dark']) {
    await page.evaluate((next) => {
      document.documentElement.dataset.theme = next
    }, theme)
    const icons = await cards.evaluateAll((elements) =>
      Promise.all(
        elements.map(async (card) => {
          const visible = [...card.querySelectorAll('.diagram-icon img, .diagram-icon svg')].filter(
            (icon) => icon.checkVisibility()
          )
          const icon = visible[0]!
          const img = icon instanceof HTMLImageElement ? icon : undefined
          await img?.decode()
          const image = icon.getBoundingClientRect()
          const label = card.querySelector('strong')!.getBoundingClientRect()
          return {
            count: visible.length,
            local: img
              ? new URL(img.src).origin === location.origin
              : icon instanceof SVGSVGElement,
            src: img?.getAttribute('src'),
            fits:
              image.width > 0 &&
              image.right < label.left &&
              Math.abs(image.y + image.height / 2 - label.y - label.height / 2) < 1
          }
        })
      )
    )
    expect(icons).toHaveLength(6)
    for (const icon of icons) expect(icon).toMatchObject({ count: 1, local: true, fits: true })
    expect(icons[0]?.src).toBe('/diagram-icons/svgl/react_' + theme + '.svg')
    expect(icons[1]?.src).toBeUndefined()
    expect(await positions()).toEqual(before)
    await page.screenshot({ path: join(directory, 'brands-' + theme + '.png') })
  }
})

it.each(['light', 'dark'])(
  'presents the MCP example as one continuous canvas in %s',
  async (theme) => {
    const { page } = host
    const en = theme === 'dark'
    await setElectronContentSize(host.application, {
      width: en ? 920 : 1190,
      height: en ? 594 : 690
    })
    await page.goto(
      host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?theme=' + theme + '&dense'
    )
    const root = page.locator('.canvas-diagram')
    const session = root.getByRole('button', { name: en ? /Agent session/ : /Agent 会话服务/ })
    await session.waitFor()
    await page.mouse.move(1, 1)
    await page.screenshot({ path: join(directory, 'mcp-' + theme + '.png') })
    expect(await root.getByText(en ? 'Implemented' : '已实现', { exact: true }).count()).toBe(0)
    const title = root.getByRole('button', { name: en ? /Drag diagram/ : /拖动图解/ })
    const normal = await title.evaluate((el) => {
      const style = getComputedStyle(el)
      const label = el.getBoundingClientRect()
      const items = Array.from(
        el.closest('section')!.querySelectorAll('.diagram-group, .diagram-shape'),
        (item) => item.getBoundingClientRect()
      )
      return {
        size: style.fontSize,
        height: style.height,
        cursor: style.cursor,
        color: style.color,
        left: label.left - Math.min(...items.map((box) => box.left)),
        gap: Math.min(...items.map((box) => box.top)) - label.bottom
      }
    })
    const paneCursor = await page
      .locator('.react-flow__pane')
      .evaluate((el) => getComputedStyle(el).cursor)
    expect(paneCursor).toMatch(/^url\(/)
    expect(normal).toMatchObject({ size: '12px', height: '24px', cursor: paneCursor })
    expect(Math.abs(normal.left)).toBeLessThan(1)
    expect(normal.gap).toBeGreaterThan(2)
    expect(normal.gap).toBeLessThanOrEqual(5)
    await title.hover()
    expect(await title.evaluate((el) => getComputedStyle(el).color)).not.toBe(normal.color)
    await page.screenshot({ path: join(directory, 'mcp-' + theme + '-title.png') })
    await page.mouse.down()
    const pressedCursor = await title.evaluate((el) => getComputedStyle(el).cursor)
    await page.mouse.up()
    expect(pressedCursor).toBe(paneCursor)
    const graph = root.locator('.diagram-stage')
    const blank = await graph.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const x = r.left + 3,
        y = r.top + r.height / 2
      return { x, y, pane: !!document.elementFromPoint(x, y)?.closest('.react-flow__pane') }
    })
    expect(blank.pane).toBe(true)
    const labels = await root.locator('.diagram-link, .diagram-shape strong').evaluateAll((items) =>
      items.map((el) => {
        const r = el.getBoundingClientRect()
        return {
          x: r.x,
          y: r.y,
          right: r.right,
          bottom: r.bottom,
          truncated: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1
        }
      })
    )
    expect(labels.length).toBe(18)
    for (const [i, a] of labels.entries()) {
      expect(a.truncated).toBe(false)
      expect(
        labels
          .slice(i + 1)
          .every((b) => a.x >= b.right || a.right <= b.x || a.y >= b.bottom || a.bottom <= b.y)
      ).toBe(true)
    }
    await session.click()
    const ask = root.getByRole('button', { name: en ? 'Ask Agent' : '追问' })
    await ask.waitFor()
    await page.mouse.move(1, 1)
    await page.screenshot({ path: join(directory, 'mcp-' + theme + '-selected.png') })
    const panel = root.locator('.diagram-panel')
    const box = (await panel.boundingBox())!
    const origin = (await session.boundingBox())!
    const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    expect(
      box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= size.width &&
        box.y + box.height <= size.height
    ).toBe(true)
    expect(box.y >= origin.y + origin.height || box.y + box.height <= origin.y).toBe(true)
    await session.press('Tab')
    expect(
      await root
        .getByRole('button', { name: /AgentSessionService.ts/ })
        .evaluate((el) => el === document.activeElement)
    ).toBe(true)
    await page.mouse.click(blank.x, blank.y)
    await ask.waitFor({ state: 'hidden' })
    const before = await session.boundingBox()
    await page.mouse.move(blank.x, blank.y)
    await page.mouse.down()
    await page.mouse.move(blank.x + 35, blank.y + 22, { steps: 5 })
    await page.mouse.up()
    expect((await session.boundingBox())!.x).toBeGreaterThan(before!.x + 20)
    await session.click()
    await ask.waitFor()
    await session.press('ArrowRight')
    const http = root.getByRole('button', { name: /HTTP/ })
    expect(await http.getAttribute('aria-pressed')).toBe('true')
    await http.press('Escape')
    expect(await http.evaluate((el) => el === document.activeElement)).toBe(true)
    await ask.waitFor({ state: 'hidden' })
    const remove = root
      .locator('header')
      .getByRole('button', { name: en ? 'Delete diagram' : '删除图解' })
    await remove.click()
    const button = (await remove.boundingBox())!
    const confirmation = root.getByRole('alert')
    const dialog = (await confirmation.boundingBox())!
    expect(dialog.x <= button.x + button.width && dialog.x + dialog.width >= button.x).toBe(true)
    await confirmation.getByRole('button', { name: en ? 'Cancel' : '取消' }).press('Escape')
    await confirmation.waitFor({ state: 'hidden' })
  },
  30000
)

it('keeps long notes and source actions reachable in a narrow viewport', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 438, height: 422 })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?compact')
  const root = page.locator('.canvas-diagram')
  const title = '保存选中对象的工作区状态与关联代码并更新本地元数据（FileCanvasImageRepository）'
  const label = root.getByRole('button', { name: `拖动图解「${title}」` })
  expect(await label.getAttribute('title')).toContain(title)
  const text = await label.locator('span').evaluate(async (el) => {
    await document.fonts.ready
    return {
      overflows: el.scrollWidth > el.clientWidth,
      overflowStyle: getComputedStyle(el).textOverflow
    }
  })
  expect(text).toEqual({ overflows: true, overflowStyle: 'ellipsis' })
  const card = root.getByRole('button', { name: /工作区中原始图片/ })
  await card.click()
  const panel = root.locator('.diagram-panel')
  await panel.waitFor()
  await page.mouse.move(1, 1)
  await page.screenshot({ path: join(directory, 'compact.png') })
  const inspect = (el: Element) => {
    const r = el.getBoundingClientRect()
    return (
      r.left >= 0 &&
      r.top >= 0 &&
      r.right <= innerWidth &&
      r.bottom <= innerHeight &&
      el.scrollWidth <= el.clientWidth + 1
    )
  }
  expect(await panel.evaluate(inspect)).toBe(true)
  const info = (await panel.boundingBox())!
  const selected = (await card.boundingBox())!
  expect(info.y + info.height <= selected.y || info.y >= selected.y + selected.height).toBe(true)
  expect(
    await root.locator('.diagram-description').evaluate((el) => el.scrollHeight > el.clientHeight)
  ).toBe(true)
  await root.getByRole('button', { name: '追问' }).click()
  expect(await panel.evaluate(inspect)).toBe(true)
  await root.getByRole('button', { name: /Alice/ }).press('Escape')
  await root.getByRole('button', { name: '追问' }).press('Escape')
  expect(await card.evaluate((el) => el === document.activeElement)).toBe(true)
}, 30000)

it('keeps sequence messages ordered, including self calls, on a long trace', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 872, height: 580 })
  await page.goto(
    host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?theme=light&sequence'
  )
  const root = page.locator('.canvas-diagram')
  await root.getByRole('button', { name: '剪贴板', exact: true }).waitFor()
  const labels = root.locator('.diagram-link')
  expect(await labels.allTextContents()).toEqual([
    '粘贴',
    '保存',
    '写入原图',
    '返回图片 ID',
    '渲染图片'
  ])
  const rows = await labels.evaluateAll((items) => items.map((el) => el.getBoundingClientRect().y))
  expect(rows.every((y, i) => !i || y > rows[i - 1]!)).toBe(true)
  await page.mouse.move(1, 1)
  await page.screenshot({ path: join(directory, 'sequence.png') })
}, 30000)

it.each(['light', 'dark'] as const)(
  'renders grouped diagrams with keyboard controls in %s',
  async (theme) => {
    const { page } = host
    const en = theme === 'dark'
    await setElectronContentSize(host.application, {
      width: en ? 690 : 872,
      height: en ? 482 : 580
    })
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasDiagram.html?theme=' + theme)
    const root = page.locator('.canvas-diagram')
    await root.waitFor()
    const storage = root.getByRole('button', { name: en ? /Asset store/ : /图片存储/ })
    await storage.click()
    const bounds = await root.evaluate((el) => {
      const scene = el.querySelector('.diagram-stage')!
      const rect = el.getBoundingClientRect()
      return {
        overflow: scene.scrollWidth - scene.clientWidth,
        height: scene.scrollHeight - scene.clientHeight,
        visible:
          rect.x >= 0 && rect.y >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight
      }
    })
    expect(bounds).toEqual({ overflow: 0, height: 0, visible: true })
    const proposal = root.locator('.diagram-link[data-status="proposed"]')
    const status = en ? 'Proposed' : '提议'
    expect(await proposal.getAttribute('aria-label')).toContain(status)
    expect(
      await proposal.evaluate((el, label) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        let node
        while ((node = walker.nextNode())) {
          const start = node.textContent!.indexOf(label)
          if (start < 0) continue
          const range = document.createRange()
          range.setStart(node, start)
          range.setEnd(node, start + label.length)
          const text = range.getBoundingClientRect()
          const box = el.getBoundingClientRect()
          return text.width > 0 && text.left >= box.left && text.right <= box.right
        }
        return false
      }, status)
    ).toBe(true)
    await page.mouse.move(1, 1)
    await page.screenshot({ path: join(directory, theme + '.png') })
    await root.getByRole('button', { name: en ? /Explore ·/ : /展开 ·/ }).press('Enter')
    await root.getByText(en ? 'Write PNG' : '写入 PNG').waitFor()
    const header = root.locator('header')
    await header.hover()
    expect(await header.getByRole('button').count()).toBe(4)
    expect(
      await header.getByRole('button', { name: en ? 'Diagram tools' : '图解工具' }).count()
    ).toBe(1)
    expect(await header.textContent()).toBe(
      en ? 'From clipboard to canvas / Asset store' : '图片如何从剪贴板进入画布 / 图片存储'
    )
    await page.screenshot({ path: join(directory, theme + '-expanded.png') })
    await root.getByRole('button', { name: en ? 'Back one level' : '返回上一级' }).click()
    await storage.waitFor()
    expect(await storage.getAttribute('aria-pressed')).toBe('true')
    expect(await storage.evaluate((el) => el === document.activeElement)).toBe(true)
    await root.getByRole('button', { name: en ? 'Ask Agent' : '追问' }).click()
    const author = root.getByRole('button', { name: /Alice/ })
    expect(await author.getAttribute('aria-pressed')).toBe('true')
    await author.press('ArrowRight')
    const peer = root.getByRole('button', { name: /Bob/ })
    expect(await peer.evaluate((el) => el === document.activeElement)).toBe(true)
    await peer.press('Enter')
    await page.screenshot({ path: join(directory, theme + '-draft.png') })
    await root.getByRole('button', { name: en ? 'Fill draft' : '填入草稿' }).click()
    await page.locator('body[data-drafted="Bob"]').waitFor()
    await root.getByRole('button', { name: en ? 'Delete diagram' : '删除图解' }).click()
    await root.getByRole('button', { name: en ? 'Cancel' : '取消' }).click()
    await storage.waitFor()
  },
  30000
)

it.each([...diagramKinds])(
  'fits %s notation, labels and controls in a real canvas',
  async (kind) => {
    const { page } = host
    for (const theme of ['light', 'dark']) {
      const en = theme === 'dark'
      const sample = diagramSamples(en)[kind]
      await setElectronContentSize(
        host.application,
        en ? { width: 860, height: 612 } : { width: 1290, height: 810 }
      )
      await page.goto(
        host.baseUrl +
          'tests/fixtures/presentation/canvasDiagram.html?kind=' +
          kind +
          '&theme=' +
          theme
      )
      const root = page.getByRole('region', { name: sample.title })
      await root.waitFor()
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all([...document.images].map((i) => i.decode()))
      })
      await page.mouse.move(1, 1)
      await root.screenshot({ path: join(directory, kind + '-' + theme + '.png'), scale: 'css' })
      // Equal roles use the same surface in either theme, independent of order.
      const surface: Partial<Record<typeof kind, string>> = {
        architecture: '.diagram-shape',
        sequence: '.diagram-shape',
        swimlane: '.diagram-group[data-lane] > span',
        timeline: '.diagram-moment i',
        waterfall: '.diagram-span i'
      }
      if (surface[kind]) {
        const colors = await root
          .locator(surface[kind])
          .evaluateAll((items) => items.map((item) => getComputedStyle(item).backgroundColor))
        expect(colors.length).toBeGreaterThan(1)
        expect(new Set(colors).size).toBe(1)
      }
      const visible = await root.evaluate((el) => {
        const stage = el.querySelector('.diagram-stage')!.getBoundingClientRect()
        const tiles = Array.from(el.querySelectorAll('.diagram-shape'), (e) =>
          e.getBoundingClientRect()
        )
        const labels = Array.from(el.querySelectorAll('.diagram-link:not(:empty)'), (e) =>
          e.getBoundingClientRect()
        )
        const overlaps = (a: DOMRect, b: DOMRect) =>
          a.right > b.x + 1 && a.x < b.right - 1 && a.bottom > b.y + 1 && a.y < b.bottom - 1
        return {
          clipped: [...tiles, ...labels].some(
            (rect) =>
              rect.x < stage.x - 1 ||
              rect.y < stage.y - 1 ||
              rect.right > stage.right + 1 ||
              rect.bottom > stage.bottom + 1
          ),
          collisions: labels.some((a, i) =>
            [...tiles, ...labels.slice(i + 1)].some((b) => overlaps(a, b))
          ),
          overflow: Array.from(el.querySelectorAll('.diagram-shape'))
            .filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1)
            .map((e) => e.textContent),
          // The compact state endpoints keep their names for screen readers only.
          truncated: Array.from(
            el.querySelectorAll('.diagram-link__label, .diagram-name strong, .diagram-member > *')
          )
            .filter(
              (e) =>
                !e.closest(
                  '.diagram-stage[data-kind="state"] .diagram-shape:is([data-shape="start"], [data-shape="end"]):not([data-status="proposed"])'
                )
            )
            .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
            .map((e) => e.textContent),
          shapes: tiles.length,
          paths: el.querySelectorAll('.diagram-connection').length
        }
      })
      expect(visible, kind + ' ' + theme).toEqual({
        clipped: false,
        collisions: false,
        overflow: [],
        truncated: [],
        shapes: sample.nodes.length,
        paths: sample.edges.length
      })
      if (kind === 'sequence') {
        const loop = await root.evaluate((el) => {
          const path = el.querySelectorAll<SVGPathElement>('.diagram-connection')[1]!
          const arc = path.getBoundingClientRect()
          const badge = el.querySelector('[data-step="2"]')!.getBoundingClientRect()
          const next = el.querySelector('[data-step="3"]')!.getBoundingClientRect()
          const length = path.getTotalLength()
          return {
            aspect: arc.width / arc.height,
            labelGap: badge.left - arc.right,
            labelOffset: Math.abs((badge.top + badge.bottom - arc.top - arc.bottom) / 2),
            nextGap: next.top - arc.bottom,
            pointsLeft: path.getPointAtLength(length).x < path.getPointAtLength(length - 2).x
          }
        })
        expect(loop.aspect).toBeGreaterThan(0.7)
        expect(loop.aspect).toBeLessThan(1)
        expect(loop.labelGap).toBeGreaterThan(5)
        expect(loop.labelGap).toBeLessThan(15)
        expect(loop.labelOffset).toBeLessThan(1)
        expect(loop.nextGap).toBeGreaterThan(0)
        expect(loop.pointsLeft).toBe(true)
      }
      if (kind === 'er') {
        // Key indicators must not indent one field name relative to the next.
        const columns = await root.locator('.diagram-shape').evaluateAll((tables) =>
          tables.map((table) => {
            const names = Array.from(table.querySelectorAll('.diagram-member > span'))
            return new Set(names.map((field) => Math.round(field.getBoundingClientRect().left)))
              .size
          })
        )
        expect(columns).toEqual(sample.nodes.map(() => 1))
      }
      if (kind === 'mind-map') {
        const strokes = await root
          .locator('.diagram-connection')
          .evaluateAll((paths) => paths.map((path) => getComputedStyle(path).stroke))
        const color = (id: string) => strokes[sample.edges.findIndex((edge) => edge.to === id)]
        expect(color('run')).not.toBe(color('model'))
        expect(color('deps')).toBe(color('model'))
        expect(color('sessions')).toBe(color('run'))
      }
      const first = root.locator('.diagram-shape').first()
      await first.click()
      await root.getByRole('button', { name: en ? 'Ask Agent' : '追问' }).waitFor()
      await first.press('Escape')
      expect(await first.evaluate((e) => document.activeElement === e)).toBe(true)
    }
  },
  30000
)

it('keeps proposal text inside the shapes when names wrap in a narrow window', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 640, height: 600 })
  for (const kind of diagramKinds) {
    await page.goto(
      host.baseUrl +
        'tests/fixtures/presentation/canvasDiagram.html?theme=dark&longNames&kind=' +
        kind
    )
    const root = page.getByRole('region', { name: diagramSamples(true)[kind].title })
    await root.waitFor()
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    const outside = await root.locator('.diagram-shape').evaluateAll((shapes) =>
      shapes
        .filter((button) => {
          const rect = button.getBoundingClientRect()
          const status = button.querySelector('small')
          if (!status || status.scrollWidth > status.clientWidth + 1) return true
          return [status, button.querySelector('strong')!].some((text) => {
            const box = text.getBoundingClientRect()
            return (
              box.top <= rect.top ||
              box.bottom >= rect.bottom ||
              box.left <= rect.left ||
              box.right >= rect.right
            )
          })
        })
        .map((button) => button.textContent)
    )
    expect.soft(outside, kind).toEqual([])
  }
}, 30000)

it('preserves the proposal label on compact initial and final states in both languages', async () => {
  const { page } = host
  for (const theme of ['light', 'dark']) {
    await page.goto(
      host.baseUrl +
        'tests/fixtures/presentation/canvasDiagram.html?kind=state&proposal&theme=' +
        theme
    )
    const root = page.locator('.canvas-diagram')
    await root.waitFor()
    const proposals = root.locator('.diagram-shape small')
    expect(await proposals.count()).toBe(2)
    const readable = await proposals.evaluateAll((items) =>
      items.every((el) => {
        const label = el.getBoundingClientRect()
        const box = el.parentElement!.getBoundingClientRect()
        return (
          label.width > 12 &&
          label.height > 6 &&
          box.width >= label.width - 1 &&
          box.height >= label.height - 1
        )
      })
    )
    expect(readable).toBe(true)
    await root.screenshot({
      path: join(directory, 'state-proposed-' + theme + '.png'),
      scale: 'css'
    })
  }
})
