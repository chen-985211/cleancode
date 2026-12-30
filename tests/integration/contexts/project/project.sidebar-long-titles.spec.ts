import { join } from 'node:path'
import type { Locator } from 'playwright'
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
      if (list !== projects)
        await sidebar.getByRole('radio', { name: english ? 'Sessions' : '会话' }).click()
      const session = list.locator('.sidebar-session').filter({ hasText: sessionTitle })
      await session.hover()
      const tip = page.getByRole('tooltip').filter({ hasText: sessionTitle })
      await tip.waitFor()
      const surface = page.locator('.cc-tooltip-content').filter({ has: tip })
      const bounds = await surface.evaluate(async (el) => {
        await Promise.allSettled(el.getAnimations().map((animation) => animation.finished))
        const box = el.getBoundingClientRect()
        return { left: box.left, right: box.right }
      })
      expect(bounds.left).toBeGreaterThanOrEqual(right)
      expect(bounds.right).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth))
      if (list !== projects) expect(await tip.textContent()).toContain(branch)
      expect(await session.evaluate((el) => el.clientHeight)).toBe(30)
      expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      const clipped = await checkTitle(session.getByText(sessionTitle, { exact: true }))
      if (style !== 'dropdown') expect(clipped).toBe(true)
      expect(await checkTitle(list.getByText(shortTitle, { exact: true }))).toBe(false)
      await page.keyboard.press('Escape')
      await tip.waitFor({ state: 'hidden' })
    }
  },
  30_000
)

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
