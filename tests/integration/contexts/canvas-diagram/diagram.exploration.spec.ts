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
    await button('对比上一版').click({ timeout: 3000 })
    await page.getByText(/原调度器/).waitFor()
    await button('核对静态依赖').click()
    await page.getByText(/src\/ui.ts → src\/run.ts/).waitFor()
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
    expect(await region.locator('[data-primary="true"].diagram-connection').count()).toBe(5)
  }
)

async function save(format: 'SVG' | 'PNG', name: string) {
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
  await page.getByRole('button', { name: '导出 ' + format }).click()
  expect(await page.getByRole('alert').allTextContents()).toEqual([])
  await expect
    .poll(() => host.application.evaluate(() => (globalThis as { lastSaved?: string }).lastSaved), {
      timeout: 5000
    })
    .toBe('completed')
  return readFile(file)
}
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
