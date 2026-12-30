import { join } from 'node:path'
import Pin02Icon from '@hugeicons/core-free-icons/Pin02Icon'
import type { Locator } from 'playwright'
import { selectProjectStyle } from '../../../support/e2eProjectSidebar'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
import { setElectronContentSize } from '../../../support/e2eWindow'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'

const directory = 'test-results/project-sidebar-long-titles'
const host = useElectronComponentWindow(
  { CLEANCODE_RASTER_WINDOW_MODE: undefined },
  { directory, scope: 'Production sidebar with long conversation and branch names.' }
)
beforeAll(() => assertElectronRunsInBackground(host.application))

async function checkTitle(title: Locator) {
  const style = await title.evaluate((el) => {
    const viewport = el.parentElement!
    return {
      clipped: viewport.scrollWidth > viewport.clientWidth,
      overflow: getComputedStyle(viewport).textOverflow,
      mask: getComputedStyle(el).maskImage
    }
  })
  expect(style.overflow).toBe('clip')
  if (style.clipped) expect(style.mask).toContain('linear-gradient')
  else expect(style.mask).toBe('none')
  return style.clipped
}

it.each([
  ['dropdown', '下拉框', '帮我画出 CleanCode MCp 实现的架构图'],
  ['tabs', '标签', '复核布局和输入状态 '.repeat(10).trim()],
  ['tree', 'Tree', 'ResolveLongConversationNamesWithoutAnySpaces'.repeat(3)]
] as const)(
  'fits the branch action and fades long conversation titles in %s',
  async (style, option, sessionTitle) => {
    const { page, application, baseUrl } = host
    const english = style === 'tree'
    const theme = english ? 'dark' : 'light'
    const branch = 'feat/sidebar-project-sessions'
    const shortTitle = english ? 'Short' : '帮我看一下有哪些待办'
    const query = new URLSearchParams({
      projects: '1',
      projectName: english ? 'project-name-with-a-very-long-unbroken-identifier' : 'cleancode',
      sessions: '5',
      locale: english ? 'en' : 'zh-CN',
      theme,
      branch
    })
    query.append('sessionTitle', shortTitle)
    query.append('sessionTitle', sessionTitle)
    await setElectronContentSize(application, { width: english ? 850 : 1100, height: 640 })
    await page.emulateMedia({ colorScheme: theme })
    await page.goto(baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?' + query)
    const sidebar = page.locator('#project-sidebar')
    await sidebar.getByRole('button', { name: english ? 'Project style' : '项目样式' }).click()
    await page.getByRole('menuitemradio', { name: option, exact: true }).click()
    await page.locator('.sidebar-popover').waitFor({ state: 'detached' })
    const projects = sidebar.locator('#sidebar-projects .project-list')
    const workspace = projects.locator('.workspace-row')
    const row = projects.locator('.sidebar-session').filter({ hasText: sessionTitle })
    const arrow = workspace.locator('.default-branch-selector__toggle')
    await row.waitFor()
    await workspace.hover()
    await page.keyboard.press('Escape')
    await page.locator('.cc-tooltip-content').waitFor({ state: 'detached' })
    await sidebar.screenshot({ path: join(directory, style + '.png'), scale: 'css' })
    const right = await sidebar
      .getByRole('radiogroup')
      .evaluate((el) => el.getBoundingClientRect().right)
    for (const item of [workspace, row, arrow]) {
      expect(await item.evaluate((el) => el.getBoundingClientRect().right)).toBeCloseTo(right, 0)
    }
    expect(await projects.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    await checkTitle(workspace.locator('.workspace-row__name > span'))
    if (style !== 'tabs') {
      expect(await checkTitle(sidebar.locator('.project-card__name > span'))).toBe(english)
    }
    await arrow.click()
    await page.locator('.branch-selector-popover').waitFor()
    await page.keyboard.press('Escape')
    await arrow.and(page.locator(':focus')).waitFor()
    for (const list of [projects, sidebar.locator('#sidebar-sessions')]) {
      if (list !== projects) {
        const top = await projects.evaluate((el) => el.getBoundingClientRect().top)
        await sidebar.getByRole('radio', { name: english ? 'Sessions' : '会话' }).click()
        // The outgoing workspace rows should fade in place even with a different picker height.
        expect(await projects.evaluate((el) => el.getBoundingClientRect().top)).toBe(top)
        const picker = sidebar.getByRole('group', { name: english ? 'Switch project' : '切换项目' })
        expect(await picker.getByRole('button').textContent()).toBe(query.get('projectName'))
        expect(await picker.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
        expect(await checkTitle(picker.locator('.project-card__name > span'))).toBe(english)
      }
      const session = list.locator('.sidebar-session').filter({ hasText: sessionTitle })
      await session.hover()
      expect(await session.evaluate((el) => el.clientHeight)).toBe(30)
      expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      const clipped = await checkTitle(session.getByText(sessionTitle, { exact: true }))
      if (style !== 'dropdown') expect(clipped).toBe(true)
      expect(await checkTitle(list.getByText(shortTitle, { exact: true }))).toBe(false)
      const tip = page.getByRole('tooltip')
      if (list === projects) {
        await list.locator('.sidebar-session').filter({ hasText: shortTitle }).focus()
        await page.keyboard.press('Tab')
        await session.and(page.locator(':focus')).waitFor()
        expect(await session.getAttribute('aria-describedby')).toBeNull()
        expect(await tip.count()).toBe(0)
        continue
      }
      await tip.waitFor()
      expect(await tip.textContent()).toBe(query.get('projectName') + ' / ' + branch)
      const surface = page.locator('.cc-tooltip-content').filter({ has: tip })
      const bounds = await surface.evaluate(async (el) => {
        await Promise.allSettled(el.getAnimations().map((animation) => animation.finished))
        const box = el.getBoundingClientRect()
        return { left: box.left, right: box.right, bottom: box.bottom }
      })
      expect(bounds.bottom).toBeLessThanOrEqual((await session.boundingBox())!.y)
      expect(bounds.left).toBeGreaterThanOrEqual(0)
      expect(bounds.right).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth))
      await page.keyboard.press('Escape')
      await tip.waitFor({ state: 'hidden' })
    }
  },
  30_000
)

it('eases between wrapped tabs, dropdown and tree without moving the header or deferring input', async () => {
  const { page, baseUrl } = host
  const query = new URLSearchParams({ projects: '6', sessions: '2' })
  await page.goto(baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?' + query)
  await selectProjectStyle(page, '标签')
  const trigger = page.getByRole('button', { name: '项目样式' })
  const panel = page.locator('#sidebar-projects')
  const header = page.locator('.project-sidebar__section-header')
  const bounds = await header.boundingBox()
  for (const [option, style] of [
    ['下拉框', 'dropdown'],
    ['树状', 'tree'],
    ['标签', 'tabs']
  ] as const) {
    await trigger.click()
    const item = page.getByRole('menuitemradio', { name: option })
    const change = await item.evaluate(async (button: HTMLElement) => {
      const panel = document.getElementById('sidebar-projects')!
      button.click()
      await Promise.resolve()
      const animation = panel
        .getAnimations({ subtree: true })
        .find((a) => a instanceof CSSAnimation && a.animationName === 'project-style-enter')
      if (!animation) return null
      animation.pause()
      animation.currentTime = Number(animation.effect!.getComputedTiming().endTime) / 2
      const opacity = Number(getComputedStyle(panel, '::after').opacity)
      const target = panel.querySelector('button')!
      const rect = target.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      const state = {
        opacity,
        interactive: target.contains(hit),
        style: panel.dataset.style,
        listOpacity: getComputedStyle(panel).opacity
      }
      animation.play()
      await animation.finished
      const final = target.getBoundingClientRect()
      return { ...state, steady: final.x === rect.x && final.y === rect.y }
    })
    expect(change).toMatchObject({ interactive: true, steady: true, style, listOpacity: '1' })
    expect(change!.opacity).toBeGreaterThan(0)
    expect(change!.opacity).toBeLessThan(1)
    await page.locator('#sidebar-projects[data-style-enter]').waitFor({ state: 'detached' })
    expect(await panel.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none')
    expect(await header.boundingBox()).toEqual(bounds)
    expect(await trigger.evaluate((element) => document.activeElement === element)).toBe(true)
  }
}, 30_000)

it('continues from the visible project list on a second style choice instead of flashing again', async () => {
  const { page, baseUrl } = host
  await page.goto(baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?projects=3')
  await selectProjectStyle(page, '标签')
  const trigger = page.getByRole('button', { name: '项目样式' })
  await trigger.click()
  const result = await page
    .getByRole('menuitemradio', { name: '树状' })
    .evaluate(async (button: HTMLElement) => {
      const panel = document.getElementById('sidebar-projects')!
      const menu = document.querySelector<HTMLButtonElement>('.project-sidebar__device button')!
      button.click()
      await Promise.resolve()
      const transitions = () =>
        panel
          .getAnimations({ subtree: true })
          .filter((a) => a instanceof CSSAnimation && a.animationName === 'project-style-enter')
      const animation = transitions()[0]
      animation.pause()
      animation.currentTime = Number(animation.effect!.getComputedTiming().endTime) / 2
      const before = Number(getComputedStyle(panel, '::after').opacity)
      menu.click()
      await Promise.resolve()
      const dropdown = Array.from(
        document.querySelectorAll<HTMLElement>('[role=menuitemradio]')
      ).find((option) => option.textContent?.includes('下拉框'))!
      dropdown.click()
      await Promise.resolve()
      const after = Number(getComputedStyle(panel, '::after').opacity)
      const active = transitions()
      active.forEach((effect) => effect.finish())
      return { before, after, style: panel.dataset.style, count: active.length }
    })
  expect(result.style).toBe('dropdown')
  expect(result.count).toBe(1)
  expect(result.before).toBeGreaterThan(0)
  expect(result.before).toBeLessThan(1)
  expect(result.after).toBeCloseTo(result.before)
}, 30_000)

it('enlarges only the project tab pin and keeps it visible beside long names', async () => {
  const { page, baseUrl } = host
  const query = new URLSearchParams({ projects: '1', projectName: 'long-project-name-'.repeat(3) })
  await page.goto(baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?' + query)
  await selectProjectStyle(page, '标签')
  const entry = page.locator('#sidebar-projects [data-project-entry]')
  await entry.click({ button: 'right' })
  await page.getByRole('menuitem', { name: '置顶', exact: true }).click()
  const expectPin = async (parent: Locator, size: number) => {
    const pin = parent.locator('.sidebar-pin')
    await pin.waitFor()
    expect(await pin.boundingBox()).toMatchObject({ width: size, height: size })
    const paths = await pin
      .locator('path')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('d')))
    expect(paths).toEqual(Pin02Icon.map(([, attributes]) => attributes.d))
    expect(
      await pin.evaluate((svg) => getComputedStyle(svg).fill === getComputedStyle(svg).color)
    ).toBe(true)
  }
  await expectPin(entry, 14)
  for (const style of ['下拉框', '树状'] as const) {
    await selectProjectStyle(page, style)
    await expectPin(entry, 12)
  }
  await page.getByRole('radio', { name: '会话' }).click()
  await expectPin(page.getByRole('group', { name: '切换项目' }), 12)
}, 30_000)

it('switches projects above a scrolled global session list without filtering or moving it', async () => {
  const { page, baseUrl } = host
  const query = new URLSearchParams({ projects: '3', sessions: '20', sessionTitle: 'Same title' })
  await page.goto(baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?' + query)
  await page.getByRole('radio', { name: '会话' }).click()
  const list = page.locator('#sidebar-sessions')
  const rows = list.locator('.sidebar-session')
  const picker = page.getByRole('group', { name: '切换项目' }).getByRole('button')
  const bounds = await picker.boundingBox()
  await list.evaluate((el) => el.scrollTo(0, 390))
  expect(await picker.boundingBox()).toEqual(bounds)
  const before = await rows.allTextContents()
  expect(before).toHaveLength(60)
  await picker.click()
  const search = page.getByRole('searchbox', { name: '搜索项目' })
  await search.fill('project 2')
  await search.press('Enter')
  await picker.and(page.locator(':focus')).waitFor()
  expect(await picker.textContent()).toBe('Project 2')
  expect(await picker.boundingBox()).toEqual(bounds)
  expect(await rows.allTextContents()).toEqual(before)
  expect(await list.evaluate((el) => el.scrollTop)).toBe(390)
  expect(await page.getByRole('radio', { name: '会话' }).isChecked()).toBe(true)
}, 30_000)

it('moves the shared hint between identically named sessions in different projects', async () => {
  const { page, baseUrl } = host
  const query = new URLSearchParams({ projects: '2', sessions: '1', sessionTitle: 'Same title' })
  await page.goto(baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?' + query)
  await page.getByRole('radio', { name: '会话' }).click()
  const list = page.locator('#sidebar-sessions')
  const tip = page.getByRole('tooltip')
  for (const project of ['Project 0', 'Project 1', 'Project 0']) {
    const detail = project + ' / main'
    const row = list.getByRole('button', { name: 'Same title · ' + detail, exact: true })
    await row.hover()
    await row.and(page.locator('[aria-describedby]')).waitFor()
    expect(await tip.textContent()).toBe(detail)
  }
  await page.mouse.move(500, 220)
  await tip.waitFor({ state: 'hidden' })
}, 30_000)

it('keeps the linked branch badge between the workspace title and the more button', async () => {
  const { page, baseUrl } = host
  const query = new URLSearchParams({
    projects: '1',
    sessions: '1',
    linkedWorkspace: 'Side panel, particularly long workspace name',
    branch: 'feat/sidebar-project-sessions'
  })
  await page.goto(baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?' + query)
  const row = page.locator('.workspace-row')
  await row.hover()
  await row.locator('.workspace-row__fold').waitFor()
  const [name, badge, more] = await Promise.all(
    ['.workspace-row__name', '.badge--git', '.workspace-row__menu-button'].map((selector) =>
      row.locator(selector).boundingBox()
    )
  )
  expect(badge!.x).toBeGreaterThanOrEqual(name!.x + name!.width)
  expect(badge!.x + badge!.width).toBeLessThanOrEqual(more!.x)
  expect(await checkTitle(row.locator('.workspace-row__name > span'))).toBe(true)
  expect(await checkTitle(row.locator('.badge--git > span'))).toBe(true)
}, 30_000)
