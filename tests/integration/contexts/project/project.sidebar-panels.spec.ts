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
  'moves the lists along the selected direction and reverses at the visible position in %s',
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
