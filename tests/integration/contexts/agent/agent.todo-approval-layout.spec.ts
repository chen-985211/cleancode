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
    const keyboardScroll = await rows.evaluateHandle((el) => {
      const state = { ended: false }
      el.addEventListener(
        'scrollend',
        () => {
          state.ended = true
        },
        { once: true }
      )
      return state
    })
    await page.keyboard.press('End')
    await page.waitForFunction((state) => state.ended, keyboardScroll, { timeout: 5000 })
    await keyboardScroll.dispose()
    const {
      scrollTop: readingPosition,
      scrollHeight,
      clientHeight
    } = await rows.evaluate(({ scrollTop, scrollHeight, clientHeight }) => ({
      scrollTop,
      scrollHeight,
      clientHeight
    }))
    expect(readingPosition).toBeGreaterThan(0)
    expect(readingPosition + clientHeight).toBeGreaterThanOrEqual(scrollHeight - 2)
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

it.each([
  {
    colorScheme: 'dark',
    query: 'delete&wide',
    heading: '删除「删除审批测试」？',
    locate: '在画布中查看 删除审批测试',
    keep: '保留',
    remove: '删除',
    impact: '会话将结束，恢复记录和画布连线也会被移除。'
  },
  {
    colorScheme: 'light',
    query: 'delete&en&long',
    heading: 'Delete “Frontend preview for the shared component library and documentation site”?',
    locate:
      'Show Frontend preview for the shared component library and documentation site on canvas',
    keep: 'Keep',
    remove: 'Delete',
    impact: 'Ends the session and removes its recovery data and canvas connections.'
  }
] as const)(
  'groups the terminal name and deletion actions and reveals the impact on demand in $colorScheme',
  { timeout: 30_000 },
  async ({ colorScheme, query, heading, locate, keep, remove, impact }) => {
    const page = host.page
    await page.emulateMedia({ colorScheme })
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/todoApproval.html?' + query)
    const node = page.locator('.agent-console-node')
    const card = node.getByRole('region', { name: /Agent (工具授权|tool approval)/ })
    const title = card.getByRole('heading', { name: heading })
    await title.waitFor()
    await title.hover()
    const retain = card.getByRole('button', { name: keep, exact: true })
    const confirm = card.getByRole('button', { name: remove, exact: true })
    expect(await card.getByRole('button', { name: locate }).isVisible()).toBe(true)
    expect(await card.innerText()).not.toMatch(/preview-server|前端开发服务器/)
    expect(await card.innerText()).not.toContain(impact)
    expect(await confirm.getAttribute('aria-description')).toBe(impact)
    const actionBox = (await retain.boundingBox())!
    const headingBox = (await title.boundingBox())!
    expect(actionBox.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height)
    expect(actionBox.y - headingBox.y - headingBox.height).toBeLessThan(32)
    const bounds = (await card.boundingBox())!
    const deleteBox = (await confirm.boundingBox())!
    expect(headingBox.x).toBeGreaterThanOrEqual(bounds.x)
    expect(headingBox.x + headingBox.width).toBeLessThanOrEqual(bounds.x + bounds.width)
    expect(deleteBox.y + deleteBox.height).toBeLessThanOrEqual(bounds.y + bounds.height)
    expect((actionBox.x + deleteBox.x + deleteBox.width) / 2).toBeCloseTo(
      bounds.x + bounds.width / 2,
      0
    )
    const fills = await card
      .locator('footer button')
      .evaluateAll((actions) => actions.map((action) => getComputedStyle(action).backgroundColor))
    expect(fills[0]).toBe(fills[1])
    await node.screenshot({ path: join(directory, 'delete-terminal-' + colorScheme + '.png') })

    const tooltip = page.getByRole('tooltip', { name: impact })
    await confirm.hover()
    await tooltip.waitFor()
    await title.hover()
    await tooltip.waitFor({ state: 'hidden' })
    await retain.focus()
    await page.keyboard.press('Tab')
    await tooltip.waitFor()
    expect(await confirm.evaluate((el) => el === document.activeElement)).toBe(true)
    expect(await page.evaluate(() => window.todoApprovalFixture.decision)).toBe('')
    await (colorScheme === 'dark' ? retain : confirm).click()
    await card.waitFor({ state: 'detached' })
    expect(await page.evaluate(() => window.todoApprovalFixture.decision)).toBe(
      colorScheme === 'dark' ? 'reject' : 'approve'
    )
  }
)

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

it(
  'routes canvas input away from the previous terminal when the destination has an open approval',
  { timeout: 30_000 },
  async () => {
    const page = host.page
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/todoApproval.html?pair&navigate')
    const node = page.locator('.agent-console-node')
    await node.locator('[data-terminal-content-ready="true"]').waitFor()
    const previous = page.getByRole('textbox', { name: 'Other terminal' })
    await previous.focus()
    await page.evaluate(() => window.todoApprovalFixture.request())
    const toggle = node.getByRole('button', { name: '收起审批卡' })
    await toggle.waitFor()
    expect(await previous.evaluate((el) => el === document.activeElement)).toBe(true)
    expect(await page.evaluate(() => window.todoApprovalFixture.activateInput())).toBe(true)
    expect(await toggle.evaluate((el) => el === document.activeElement)).toBe(true)
    await page.keyboard.type('abc')
    expect(await previous.inputValue()).toBe('')
    expect(await page.evaluate(() => window.todoApprovalFixture.draft)).toBe('')
    const decisionButton = node.getByRole('button', { name: '取消', exact: true })
    await decisionButton.focus()
    expect(await page.evaluate(() => window.todoApprovalFixture.activateInput())).toBe(true)
    expect(await decisionButton.evaluate((el) => el === document.activeElement)).toBe(true)
    await page.keyboard.press('Escape')
    await previous.focus()
    expect(await page.evaluate(() => window.todoApprovalFixture.activateInput())).toBe(true)
    await page.keyboard.type('xyz')
    await page.waitForFunction(() => window.todoApprovalFixture.draft === 'xyz')
    expect(await previous.inputValue()).toBe('')
  }
)

it.each([
  ['合并', '取消', 'Tab', 'merge', 'Enter', 'approve'],
  ['取消', '合并', 'Shift+Tab', 'keep', 'Space', 'reject']
] as const)(
  'keeps the preview aligned with the keyboard decision %s while the mouse crosses the other button',
  async (focused, hovered, tab, preview, key, decision) => {
    const page = host.page
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/todoApproval.html?pair')
    await page.evaluate(() => window.todoApprovalFixture.request())
    const card = page.getByRole('region', { name: 'Agent 工具授权' })
    const keyboardButton = card.getByRole('button', { name: focused, exact: true })
    const mouseButton = card.getByRole('button', { name: hovered, exact: true })
    await mouseButton.focus()
    await page.keyboard.press(tab)
    await mouseButton.hover()
    expect(await keyboardButton.evaluate((el) => el === document.activeElement)).toBe(true)
    expect(await card.getAttribute('data-merge-preview')).toBe(preview)
    await expect
      .poll(() => readMergeDiagram(card.locator('.agent-merge')))
      .toMatchObject(
        preview === 'merge'
          ? { resultCentered: true, resultOpacity: 1, sourcesOpacity: 0 }
          : { sourcesCentered: true, sourcesOpacity: 1, resultOpacity: 0 }
      )
    await card.getByRole('heading').hover()
    expect(await card.getAttribute('data-merge-preview')).toBe(preview)
    await mouseButton.hover()
    await page.keyboard.press(key)
    await card.waitFor({ state: 'detached' })
    expect(await page.evaluate(() => window.todoApprovalFixture.decision)).toBe(decision)
  }
)

it('shows the distinguishing detail for a deletion at minimum width in English', async () => {
  const page = host.page
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(
    host.baseUrl + 'tests/fixtures/presentation/todoApproval.html?delete&en&long&namesake'
  )
  const card = page.getByRole('region', { name: 'Agent tool approval' })
  const detail = card.getByText('Terminal 1 of 2 with this name', { exact: true })
  await card.getByRole('heading').waitFor()
  expect(await detail.isVisible()).toBe(true)
  const bounds = (await card.boundingBox())!
  const hint = (await detail.boundingBox())!
  expect(hint.x).toBeGreaterThanOrEqual(bounds.x)
  expect(hint.x + hint.width).toBeLessThanOrEqual(bounds.x + bounds.width)
  expect(hint.y + hint.height).toBeLessThanOrEqual(
    (await card.getByRole('button', { name: 'Delete', exact: true }).boundingBox())!.y
  )
  await card.screenshot({ path: join(directory, 'delete-namesake.png') })
})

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
