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
  }
)
