// @vitest-environment node
import { join } from 'node:path'
import type { Locator } from 'playwright'
import type {} from '../../../fixtures/presentation/todoApproval'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
const directory = 'test-results/todo-merge-approval'
const host = useElectronComponentWindow(undefined, {
  directory,
  scope:
    'Production Agent console and xterm with a controlled session, two themes, merge preview, terminal deletion, keyboard and pointer decisions.'
})
beforeAll(() => assertElectronRunsInBackground(host.application))
it.each([
  ['zh-CN', 'light'],
  ['en', 'dark']
] as const)(
  'keeps the last row and decision buttons reachable in %s %s',
  // The first navigation also builds the isolated Vite cache for the Electron fixture.
  { timeout: 30_000 },
  async (locale, colorScheme) => {
    const page = host.page
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/todoApproval.html?' + locale)
    const card = page.locator('.agent-tool-approval-card')
    const button = card.getByRole('button', {
      name: locale === 'en' ? 'Cancel' : '合并',
      exact: true
    })
    await button.waitFor()
    const node = await page.locator('.agent-console').boundingBox()
    for (const control of await card.getByRole('button').all()) {
      const bounds = await control.boundingBox()
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(node!.y + node!.height)
    }
    const rows = card.getByRole('list')
    expect(await rows.getByRole('listitem').count()).toBe(60)
    expect(await rows.getByRole('listitem').first().textContent()).toContain(
      locale === 'en' ? 'screenshot' : '截图'
    )
    await rows.focus()
    await page.keyboard.press('End')
    await page.waitForFunction(() => {
      const list = document.querySelector('ul')!
      return list.scrollTop > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight - 2
    })
    const readingPosition = await rows.evaluate((el) => el.scrollTop)
    const connector = card.locator('.agent-merge__connector')
    await button.hover()
    await expect.poll(() => connector.evaluate((el) => getComputedStyle(el).opacity)).toBe('0')
    await card.getByRole('heading').hover()
    await expect.poll(() => connector.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    expect(await rows.evaluate((el) => el.scrollTop)).toBe(readingPosition)
    expect(await page.evaluate(() => window.todoApprovalFixture.decision)).toBe('')
    await page.locator('.agent-console-node').screenshot({ path: join(directory, locale + '.png') })
    await button.click()
    expect(await page.evaluate(() => window.todoApprovalFixture.decision)).toBe(
      locale === 'en' ? 'reject' : 'approve'
    )
  }
)

it.each(['light', 'dark'] as const)(
  'covers only the current terminal and restores its input and scroll in %s',
  { timeout: 30_000 },
  async (colorScheme) => {
    const page = host.page
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/todoApproval.html?pair')
    const node = page.locator('.agent-console-node')
    const editor = node.locator('.xterm-helper-textarea')
    await node.locator('[data-terminal-content-ready="true"]').waitFor()
    const bounds = (await node.boundingBox())!
    await page.mouse.move(bounds.x + bounds.width + 10, bounds.y)
    await editor.focus()
    await page.evaluate(() => window.todoApprovalFixture.request())
    const toggle = node.getByRole('button', { name: '收起审批卡' })
    await toggle.waitFor()
    expect(await toggle.evaluate((el) => el === document.activeElement)).toBe(true)
    const card = node.getByRole('region', { name: 'Agent 工具授权' })
    const header = node.locator('.agent-console__header')
    const more = node.locator('button[aria-haspopup="menu"]').last()
    const headerBox = (await header.boundingBox())!
    const cardBox = (await card.boundingBox())!
    expect(cardBox.y).toBeCloseTo(headerBox.y + headerBox.height, 0)
    expect(cardBox.height + cardBox.y).toBeCloseTo(bounds.y + bounds.height - 1, 0)
    expect((await more.boundingBox())!.x - (await toggle.boundingBox())!.x).toBeLessThan(38)
    const backgrounds = await card
      .getByRole('button')
      .evaluateAll((buttons) => buttons.map((button) => getComputedStyle(button).backgroundColor))
    expect(new Set(backgrounds).size).toBe(1)
    const sources = card.getByRole('listitem')
    expect(await sources.count()).toBe(2)
    const result = card.getByRole('group', { name: '合并结果' })
    expect(await result.textContent()).toBe('优化并测试自动更新')
    await node.screenshot({ path: join(directory, 'pair-' + colorScheme + '.png') })
    await toggle.click()
    expect(await editor.evaluate((el) => el === document.activeElement)).toBe(true)
    await page.keyboard.type('check update')
    await page.waitForFunction(() => window.todoApprovalFixture.draft === 'check update')
    const thumb = node.locator('.xterm-scrollable-element .scrollbar.vertical .slider')
    const scrollPosition = () => thumb.evaluate((el) => parseFloat((el as HTMLElement).style.top))
    const bottom = await scrollPosition()
    expect(bottom).toBeGreaterThan(0)
    await page.keyboard.press('Shift+PageUp')
    await expect.poll(scrollPosition).toBeLessThan(bottom)
    const readingPosition = await scrollPosition()
    const terminal = await editor.elementHandle()
    await node.getByRole('button', { name: '展开审批卡' }).click()
    await card.getByRole('button', { name: '取消' }).focus()
    await page.keyboard.press('Escape')
    expect(
      await editor.evaluate(
        (el, original) => el === original && el === document.activeElement,
        terminal
      )
    ).toBe(true)
    expect(await scrollPosition()).toBe(readingPosition)
    await page.keyboard.type('s')
    await page.waitForFunction(() => window.todoApprovalFixture.draft === 'check updates')
    expect(await page.evaluate(() => window.todoApprovalFixture.attachments)).toBe(1)
    await node.getByRole('button', { name: '展开审批卡' }).click()
    await card.getByRole('button', { name: '合并', exact: true }).click()
    await card.waitFor({ state: 'detached' })
    expect(await node.locator('button[aria-controls][aria-label*="审批卡"]').count()).toBe(0)
    expect(await editor.evaluate((el) => el === document.activeElement)).toBe(true)
  }
)

it('identifies the terminal and explains the effect before a decision at minimum size', async () => {
  const page = host.page
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/todoApproval.html?delete')
  const node = page.locator('.agent-console-node')
  const card = node.getByRole('region', { name: 'Agent 工具授权' })
  await card.getByRole('heading', { name: '删除终端' }).waitFor()
  const target = card.getByRole('group', { name: '审批目标 本地预览' })
  expect(await target.textContent()).toContain('前端开发服务器')
  expect(await target.getByRole('button', { name: '在画布中查看 本地预览' }).isVisible()).toBe(true)
  expect(await card.getByText(/清除会话恢复记录/).isVisible()).toBe(true)
  expect(await card.getByRole('button', { name: '确认删除' }).isEnabled()).toBe(true)
  await node.screenshot({ path: join(directory, 'delete-terminal.png') })
  await card.getByRole('button', { name: '保留终端' }).click()
  await card.waitFor({ state: 'detached' })
  expect(await page.evaluate(() => window.todoApprovalFixture.decision)).toBe('reject')
})

it.each([
  ['light', 'no-preference'],
  ['dark', 'reduce']
] as const)(
  'previews both merge decisions on hover and keyboard focus in %s',
  async (colorScheme, reducedMotion) => {
    const page = host.page
    await page.emulateMedia({ colorScheme, reducedMotion })
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/todoApproval.html?pair')
    await page.locator('.agent-console__header').hover()
    await page.evaluate(() => window.todoApprovalFixture.request())
    const card = page.getByRole('region', { name: 'Agent 工具授权' })
    const graph = card.locator('.agent-merge')
    await graph.waitFor()
    const cancel = card.getByRole('button', { name: '取消' })
    const merge = card.getByRole('button', { name: '合并', exact: true })
    const heading = card.getByRole('heading')
    await heading.hover()
    const original = await readMergeDiagram(graph)
    const movement = await graph.getByRole('list').evaluateHandle((el) => {
      const motion = { started: false }
      el.addEventListener(
        'transitionrun',
        (event) => {
          if ((event as TransitionEvent).propertyName === 'transform') motion.started = true
        },
        { once: true }
      )
      return motion
    })

    await cancel.hover()
    await expect
      .poll(() => readMergeDiagram(graph))
      .toMatchObject({
        sourcesCentered: true,
        sourcesTogether: false,
        sourcesOpacity: 1,
        resultOpacity: 0,
        wireOpacity: 0
      })
    expect(await movement.jsonValue()).toEqual({ started: true })
    await movement.dispose()
    if (colorScheme === 'light')
      await card.screenshot({ path: join(directory, 'hover-cancel.png') })
    await merge.hover()
    await expect
      .poll(() => readMergeDiagram(graph))
      .toMatchObject({
        sourcesCentered: true,
        sourcesTogether: true,
        resultCentered: true,
        sourcesOpacity: 0,
        resultOpacity: 1,
        wireOpacity: 0
      })
    if (colorScheme === 'light') await card.screenshot({ path: join(directory, 'hover-merge.png') })
    await cancel.hover()
    await heading.hover()
    await expect.poll(() => readMergeDiagram(graph)).toEqual(original)

    await cancel.focus()
    await page.keyboard.press('Tab')
    expect(await merge.evaluate((el) => el === document.activeElement)).toBe(true)
    await expect
      .poll(() => readMergeDiagram(graph))
      .toMatchObject({ resultCentered: true, sourcesOpacity: 0 })
    await page.keyboard.press('Shift+Tab')
    await expect
      .poll(() => readMergeDiagram(graph))
      .toMatchObject({ sourcesCentered: true, sourcesOpacity: 1, resultOpacity: 0 })
    expect(await page.evaluate(() => window.todoApprovalFixture.decision)).toBe('')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '展开审批卡' }).click()
    await expect.poll(() => readMergeDiagram(graph)).toEqual(original)
    expect(await page.evaluate(() => window.todoApprovalFixture.decision)).toBe('')
  }
)

function readMergeDiagram(graph: Locator) {
  return graph.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const source = el.querySelector('ul')!
    const result = el.querySelector('[role="group"]')!
    const midpoint = (item: Element) => {
      const rect = item.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    }
    const [a, b] = Array.from(source.querySelectorAll('.agent-merge__item'), midpoint)
    const centerX = box.x + box.width / 2
    return {
      sourceX: Math.round(a!.x),
      resultX: Math.round(midpoint(result).x),
      sourceSpacing: Math.round(b!.y - a!.y),
      sourcesCentered: Math.abs(a!.x - centerX) < 1 && Math.abs(b!.x - centerX) < 1,
      sourcesTogether: Math.abs(a!.y - b!.y) < 1,
      resultCentered: Math.abs(midpoint(result).x - centerX) < 1,
      sourcesOpacity: Number(getComputedStyle(source).opacity),
      resultOpacity: Number(getComputedStyle(result).opacity),
      wireOpacity: Number(getComputedStyle(el.querySelector('.agent-merge__connector')!).opacity)
    }
  })
}
