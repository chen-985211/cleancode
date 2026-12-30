import type { Locator } from 'playwright'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import { selectProjectStyle } from '../../../support/e2eProjectSidebar'

const host = useElectronComponentWindow(
  { CLEANCODE_RASTER_WINDOW_MODE: undefined },
  { directory: 'test-results/sidebar-panels', scope: 'Sidebar view changes and project controls' }
)
beforeAll(() => assertElectronRunsInBackground(host.application))

async function mount(style: '树状' | '标签' | '下拉框') {
  const { page, baseUrl } = host
  await page.goto(
    baseUrl + 'tests/fixtures/presentation/applicationUpdate.html?projects=11&sessions=5'
  )
  await selectProjectStyle(page, style)
  await page
    .locator('.sidebar-popover, #sidebar-projects[data-style-enter]')
    .first()
    .waitFor({ state: 'detached' })
  return page
}

it('keeps the tree at workspace depth and mounts other project sessions on first disclosure', async () => {
  const page = await mount('树状')
  const projects = page.locator('#sidebar-projects')
  const rows = projects.locator('.workspace-row')
  const toggles = rows.getByRole('button', { name: /展开会话/ })
  expect(await toggles.count()).toBe(11)
  expect(await projects.locator('.sidebar-session:visible').count()).toBe(0)
  const other = projects.locator('.project-card').nth(1)
  expect(await other.locator('.sidebar-session').count()).toBe(0)
  await toggles.nth(1).click()
  await other
    .locator('.workspace-sessions-disclosure[data-project-disclosure-state="open"]')
    .waitFor()
  expect(await projects.locator('.sidebar-session:visible').count()).toBe(5)
  expect(await toggles.count()).toBe(10)
  expect(await rows.first().locator('[aria-current="page"]').count()).toBe(1)
}, 30_000)

it.each(['树状', '标签', '下拉框'] as const)(
  'keeps both lists legible and reverses at the visible position in %s',
  async (style) => {
    const page = await mount(style)
    const result = await page.locator('#project-sidebar').evaluate(async (root) => {
      const bar = root.querySelector('.elastic-segment')!
      const [left, right] = bar.querySelectorAll('button')
      const projects = root.querySelector<HTMLElement>('#sidebar-projects')!
      const list = projects.querySelector('.project-list')!
      const start = list.getBoundingClientRect().x
      const header = root.querySelector('.project-sidebar__section-header')!
      const headerTop = header.getBoundingClientRect().top
      const pickerX = projects.querySelector('.project-switch')?.getBoundingClientRect().x
      right!.click()
      await Promise.resolve()
      const history = root.querySelector<HTMLElement>('#sidebar-sessions')!
      const position = () => ({
        left: list.getBoundingClientRect().x,
        right: history.getBoundingClientRect().x,
        opacity: [projects, history].map((panel) => getComputedStyle(panel).opacity),
        picker: root
          .querySelector('.project-sidebar__session-picker .project-switch')
          ?.getBoundingClientRect().x,
        header: header.getBoundingClientRect().top,
        active: !history.inert && projects.inert
      })
      const first = position()
      const transitions = root
        .querySelector('.project-sidebar__views')!
        .getAnimations({ subtree: true })
      for (const t of transitions) {
        t.pause()
        t.currentTime = Number(t.effect!.getComputedTiming().endTime) * 0.35
      }
      const mid = position()
      left!.click()
      await Promise.resolve()
      const reverse = position()
      for (const t of transitions) if (t.playState === 'paused') t.play()
      return { first, mid, reverse, start, headerTop, pickerX }
    })
    const { first, mid, reverse, start, headerTop, pickerX } = result
    expect(first.left).toBeCloseTo(start, 0)
    expect(mid.left).toBeLessThan(start - 4)
    expect(first.right).toBeGreaterThan(mid.right)
    expect(mid.right).toBeGreaterThan(start + 4)
    expect(mid.active).toBe(true)
    expect(mid.opacity).toEqual(['1', '1'])
    expect(reverse.opacity).toEqual(mid.opacity)
    expect(reverse.active).toBe(false)
    expect(reverse.left).toBeCloseTo(mid.left, 0)
    expect(reverse.right).toBeCloseTo(mid.right, 0)
    expect(mid.header).toBe(headerTop)
    if (style === '下拉框') expect(mid.picker).toBe(pickerX)
    await page.locator('#sidebar-sessions').waitFor({ state: 'hidden' })
    expect((await page.locator('#sidebar-projects .project-list').boundingBox())!.x).toBe(start)
  },
  30_000
)

it('matches fold hover surfaces and smoothly collapses sessions without shifting the branch', async () => {
  const page = await mount('树状')
  const card = page.locator('.project-card').first()
  const branch = card.locator('.workspace-row__fold')
  const project = card.locator('.project-card__fold')
  const hover = async (button: Locator) => {
    await button.hover()
    return button.evaluate(async (element) => {
      await Promise.allSettled(element.getAnimations().map((animation) => animation.finished))
      const style = getComputedStyle(element)
      return [
        style.width,
        style.height,
        style.borderRadius,
        style.getPropertyValue('corner-shape'),
        style.backgroundColor
      ]
    })
  }
  await branch.click()
  await card
    .locator('.workspace-sessions-disclosure[data-project-disclosure-state="open"]')
    .waitFor()
  const expected = await hover(project)
  const actual = await hover(branch)
  await page
    .locator('.cc-tooltip-content[data-state="closed"]')
    .first()
    .waitFor({ state: 'detached' })
  await page
    .locator('#project-sidebar')
    .screenshot({ path: 'test-results/sidebar-panels/session-fold.png', scale: 'css' })
  expect(actual).toEqual(expected)
  const before = await branch.boundingBox()
  const heights = await branch.evaluate(async (button: HTMLButtonElement) => {
    const card = button.closest('.project-card')!
    const samples = [card.getBoundingClientRect().height]
    button.click()
    do {
      await new Promise(requestAnimationFrame)
      samples.push(card.getBoundingClientRect().height)
    } while (card.querySelector('[data-project-disclosure-state="closing"]'))
    return samples
  })
  expect(heights.some((value) => value < heights[0]! && value > heights.at(-1)!)).toBe(true)
  expect(await branch.boundingBox()).toEqual(before)
  expect(await card.getByRole('button', { name: /Agent/ }).count()).toBe(0)
}, 30_000)

it.each([
  ['树状', 'dark'],
  ['标签', 'light']
] as const)(
  'identifies the Worktree target without changing the active project and contains a long base in %s',
  async (style, theme) => {
    const page = await mount(style)
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme
      const ref = 'refs/remotes/origin/' + 'very-long-feature-'.repeat(6) + 'base'
      window.cleancode!.listWorkspaceBaseBranches = async () => ({
        branches: [ref, 'refs/heads/main'],
        defaultBranch: ref
      })
    }, theme)
    const projects = page.locator('#sidebar-projects')
    const trigger = projects
      .locator(style === '树状' ? '.project-card__select' : '.project-switch__button')
      .nth(1)
    await trigger.click({ button: 'right' })
    await page.getByRole('menuitem', { name: '新建Worktree…', exact: true }).click()
    const form = page.getByRole('dialog', { name: '新建分支工作区' })
    await form.and(page.locator('[data-branch-workspace-spring-state="open"]')).waitFor()
    expect(
      await form.evaluate((dialog) => {
        const id = dialog.getAttribute('aria-describedby')
        return id && document.getElementById(id)?.textContent
      })
    ).toBe('Project 1')
    const input = form.getByLabel('分支名称')
    expect(await input.evaluate((field) => field === document.activeElement)).toBe(true)
    const create = form.getByRole('button', { name: '创建 Worktree' })
    expect(await create.isDisabled()).toBe(true)
    await input.fill('feat/remember-agents')
    expect(await create.isEnabled()).toBe(true)
    const bounds = await form.boundingBox()
    const header = await page.locator('.project-sidebar__section-header').boundingBox()
    expect(bounds!.x).toBeCloseTo(header!.x, 0)
    expect(Math.abs(bounds!.width - header!.width)).toBeLessThanOrEqual(1)
    expect(await form.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
    await form.locator('[aria-haspopup="menu"]').click()
    const bases = page.locator('.branch-workspace-base-menu')
    await bases.and(page.locator('[data-surface-motion-state="open"]')).waitFor()
    const menu = await bases.boundingBox()
    expect(menu!.x).toBeGreaterThanOrEqual(bounds!.x)
    expect(menu!.x + menu!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width)
    expect(
      await bases
        .getByText(/very-long-feature/)
        .evaluate((name) => name.scrollWidth <= name.clientWidth)
    ).toBe(true)
    await bases.getByText('main', { exact: true }).click()
    await form.getByText('main', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await form.waitFor({ state: 'hidden' })
    expect(
      await projects.locator('[data-project-entry][data-current]').first().textContent()
    ).toContain('Project 0')
  },
  30_000
)
