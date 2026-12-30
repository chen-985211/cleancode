import { join } from 'node:path'
import Pin02Icon from '@hugeicons/core-free-icons/Pin02Icon'
import type { Locator } from 'playwright'
import { selectProjectStyle, showSettledSessions } from '../../../support/e2eProjectSidebar'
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
    if (style === 'tree') {
      await workspace.getByRole('button', { name: /Expand sessions/ }).click()
      await projects
        .locator('.workspace-sessions-disclosure[data-project-disclosure-state="open"]')
        .waitFor()
    }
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

it('moves the existing workspace and its sessions between layouts while leaving the header and input live', async () => {
  const { page, baseUrl } = host
  await page.goto(
    baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?projects=9&sessions=2'
  )
  await selectProjectStyle(page, '标签')
  const trigger = page.getByRole('button', { name: '项目样式' })
  const header = page.locator('.project-sidebar__section-header')
  const bounds = await header.boundingBox()
  for (const [option, style] of [
    ['下拉框', 'dropdown'],
    ['树状', 'tree'],
    ['标签', 'tabs'],
    ['树状', 'tree'],
    ['下拉框', 'dropdown'],
    ['标签', 'tabs']
  ] as const) {
    await trigger.click()
    const item = page.getByRole('menuitemradio', { name: option })
    const change = await item.evaluate(async (button: HTMLElement) => {
      const panel = document.getElementById('sidebar-projects')!
      const workspace = panel.querySelector<HTMLElement>('[aria-current="page"]')!
      const session = workspace.closest('.workspace-list')!.querySelector('.sidebar-session')!
      const read = () => {
        const { x, y, width, height } = workspace.getBoundingClientRect()
        const hit = document.elementFromPoint(x + width / 2, y + height / 2)
        return { x, y, gap: session.getBoundingClientRect().y - y, live: workspace.contains(hit) }
      }
      const before = read()
      button.click()
      await Promise.resolve()
      await new Promise<void>((resolve) => {
        const layout = new ResizeObserver(() => {
          layout.disconnect()
          resolve()
        })
        layout.observe(panel)
      })
      const animations = panel
        .getAnimations({ subtree: true })
        .filter((a) => !(a instanceof CSSTransition))
      const duration = Math.max(
        ...animations.map((a) => Number(a.effect!.getComputedTiming().endTime))
      )
      const at = (fraction: number) => {
        for (const animation of animations) {
          animation.pause()
          animation.currentTime = duration * fraction
        }
        return read()
      }
      const start = at(0)
      const mid = at(0.25)
      for (const animation of animations) animation.finish()
      await Promise.allSettled(animations.map((a) => a.finished))
      return {
        before,
        start,
        mid,
        end: read(),
        style: panel.dataset.style,
        opacity: getComputedStyle(panel).opacity
      }
    })
    const { start, mid, end, before } = change
    expect(change).toMatchObject({ style, opacity: '1' })
    expect(start.x).toBeCloseTo(before.x, 0)
    expect(start.y).toBeCloseTo(before.y, 0)
    expect(Math.abs(mid.y - start.y)).toBeGreaterThan(1)
    expect(Math.abs(mid.y - end.y)).toBeGreaterThan(1)
    expect(mid.y).toBeGreaterThan(Math.min(start.y, end.y))
    expect(mid.y).toBeLessThan(Math.max(start.y, end.y))
    expect(mid.live && end.live).toBe(true)
    expect(mid.gap).toBeCloseTo(end.gap, 0)
    await page.locator('#sidebar-projects[data-style-enter]').waitFor({ state: 'detached' })
    const list = page.locator('#sidebar-projects .project-list')
    expect(await list.locator('.sidebar-scrollbar__track').isVisible()).toBe(
      await list.evaluate((el) => el.scrollHeight > el.clientHeight)
    )
    expect(await page.locator('#sidebar-projects .project-switch[inert]').count()).toBe(0)
    expect(await header.boundingBox()).toEqual(bounds)
    expect(await trigger.evaluate((element) => document.activeElement === element)).toBe(true)
  }
}, 30_000)

it('retargets from the current workspace position when a second style interrupts the first', async () => {
  const { page, baseUrl } = host
  await page.goto(baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?projects=9')
  await selectProjectStyle(page, '标签')
  const trigger = page.getByRole('button', { name: '项目样式' })
  await trigger.click()
  const result = await page
    .getByRole('menuitemradio', { name: '树状' })
    .evaluate(async (button: HTMLElement) => {
      const panel = document.getElementById('sidebar-projects')!
      const row = panel.querySelector('[aria-current="page"]')!
      const menu = document.querySelector<HTMLButtonElement>('.project-sidebar__device button')!
      const point = () => {
        const { x, y } = row.getBoundingClientRect()
        return { x, y }
      }
      const nextLayout = async () => {
        await new Promise<void>((resolve) => {
          const layout = new ResizeObserver(() => {
            layout.disconnect()
            resolve()
          })
          layout.observe(panel)
        })
      }
      const initial = point()
      button.click()
      await Promise.resolve()
      const moving = () =>
        panel.getAnimations({ subtree: true }).filter((a) => !(a instanceof CSSTransition))
      await nextLayout()
      const first = moving()
      for (const animation of first) {
        animation.pause()
        animation.currentTime = Number(animation.effect!.getComputedTiming().endTime) / 4
      }
      const before = point()
      menu.click()
      await Promise.resolve()
      const dropdown = Array.from(
        document.querySelectorAll<HTMLElement>('[role=menuitemradio]')
      ).find((option) => option.textContent?.includes('下拉框'))!
      dropdown.click()
      await Promise.resolve()
      await nextLayout()
      const after = point()
      const current = moving()
      const retained = current.some((effect) => first.includes(effect))
      current.forEach((effect) => effect.finish())
      return { initial, before, after, end: point(), style: panel.dataset.style, retained }
    })
  expect(result.style).toBe('dropdown')
  expect(result.retained).toBe(false)
  expect(result.before.y).toBeLessThan(result.initial.y)
  expect(result.after.x).toBeCloseTo(result.before.x, 0)
  expect(result.after.y).toBeCloseTo(result.before.y, 0)
  expect(result.end.x).toBeCloseTo(result.initial.x, 0)
  expect(result.end.y).not.toBeCloseTo(result.after.y, 0)
}, 30_000)

it('keeps the selected workspace visible through a layout change near the end of a long tree', async () => {
  const { page, baseUrl } = host
  await page.goto(
    baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?projects=18&sessions=5'
  )
  await selectProjectStyle(page, '标签')
  const panel = page.locator('#sidebar-projects')
  await panel.locator('.project-switch__tab button').last().click()
  await panel.locator('.sidebar-session').getByText('Agent 18.1').waitFor()
  for (const name of ['树状', '下拉框']) {
    await page.getByRole('button', { name: '项目样式' }).click()
    const check = await page
      .getByRole('menuitemradio', { name })
      .evaluate(async (button: HTMLElement) => {
        const panel = document.getElementById('sidebar-projects')!
        const selected = panel.querySelector('[aria-current="page"]')!
        const rect = () => selected.getBoundingClientRect()
        const y = rect().y
        button.click()
        await Promise.resolve()
        await new Promise<void>((resolve) => {
          const layout = new ResizeObserver(() => {
            layout.disconnect()
            resolve()
          })
          layout.observe(panel)
        })
        const positions = []
        do {
          const box = rect()
          positions.push({ top: box.top, bottom: box.bottom, right: box.right })
          await new Promise(requestAnimationFrame)
        } while (panel.getAnimations({ subtree: true }).some((a) => a.playState === 'running'))
        const area = panel.getBoundingClientRect()
        const visible = positions.every(
          (box) => box.top >= area.top && box.bottom <= area.bottom && box.right <= area.right
        )
        return { visible, y, first: positions[0].top, selected: selected.isConnected }
      })
    expect(check.visible && check.selected).toBe(true)
    expect(check.first).toBeCloseTo(check.y, 0)
  }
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
    await page.locator('#sidebar-projects[data-style-enter]').waitFor({ state: 'detached' })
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
  await showSettledSessions(page)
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
