import type { Locator, Page } from 'playwright'
import {
  selectProjectStyle,
  showSettledProjectStyle,
  showSettledSessions
} from '../../../support/e2eProjectSidebar'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
import { pollUntilState } from '../../../support/e2ePolling'
import { setElectronContentSize } from '../../../support/e2eWindow'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'

const output = 'test-results/project-sidebar-layout'
const host = useElectronComponentWindow(
  { CLEANCODE_RASTER_WINDOW_MODE: undefined },
  {
    directory: output,
    scope: 'Production sidebar with seeded project snapshots and in-memory project order.'
  }
)
beforeAll(() => assertElectronRunsInBackground(host.application))

async function mountSidebar(
  projects: number,
  style: '树状' | '标签' = '树状',
  theme: 'light' | 'dark' = 'light',
  sessions = 0
) {
  await setElectronContentSize(host.application, { width: 1100, height: 640 })
  await host.page.emulateMedia({ colorScheme: theme })
  await host.page.goto(
    host.baseUrl +
      `tests/fixtures/presentation/applicationUpdate.html?state=idle&projects=${projects}&theme=${theme}&sessions=${sessions}`
  )
  const panel = host.page.locator('#sidebar-projects')
  const requested = style === '树状' ? 'tree' : 'tabs'
  if ((await panel.getAttribute('data-style')) !== requested) {
    await showSettledProjectStyle(host.page, style)
  }
  expect(await panel.getAttribute('data-style')).toBe(requested)
  const entries = host.page.locator(style === '树状' ? '.project-card' : '.project-switch__tab')
  await entries.nth(projects - 1).waitFor()
  return host
}

function centerX(locator: Locator) {
  return locator.evaluate((element) => {
    const { x, width } = element.getBoundingClientRect()
    return x + width / 2
  })
}

it.each(['light', 'dark'] as const)(
  'aligns the device title with the project heading and task icon in %s',
  async (theme) => {
    const { page } = await mountSidebar(2, '标签', theme)
    const device = page.locator('.project-sidebar__device')
    expect(await device.locator(':scope > svg').count()).toBe(0)
    const title = device.getByText(process.platform === 'darwin' ? '这台 Mac' : '这台电脑')
    const taskIcon = page.getByRole('button', { name: '任务', exact: true }).locator('svg')
    const heading = page.locator('.project-sidebar__section-header .project-sidebar__label')
    const left = (locator: Locator) => locator.evaluate((el) => el.getBoundingClientRect().left)
    const start = await left(title)
    expect(start - (await left(page.locator('#project-sidebar')))).toBeCloseTo(24, 0)
    expect(start).toBeCloseTo(await left(heading), 0)
    expect(start).toBeCloseTo(await left(taskIcon), 0)
    const typography = await title.evaluate((el) => {
      const { fontSize, fontWeight, color } = getComputedStyle(el)
      return { fontSize, fontWeight, color }
    })
    expect(typography).toEqual({
      fontSize: '14px',
      fontWeight: '600',
      color: theme === 'light' ? 'rgb(17, 17, 20)' : 'rgb(245, 245, 247)'
    })
  },
  30_000
)

it.each(['light', 'dark'] as const)(
  'matches the theme chooser palette without recoloring the current project in %s',
  async (theme) => {
    const { page } = await mountSidebar(2, '标签', theme)
    const bar = page.locator('#project-sidebar .elastic-segment')
    await page.mouse.move(600, 400)
    const colors = await bar.evaluate((el) => {
      const palette = getComputedStyle(document.documentElement)
      const material = el.querySelector('.elastic-segment__material')!
      // Normalize computed rgb() and theme hex colors through the same browser parser.
      const parser = new OffscreenCanvas(1, 1).getContext('2d')!
      const color = (value: string) => {
        parser.fillStyle = value
        return parser.fillStyle
      }
      return {
        actual: [
          getComputedStyle(el).backgroundColor,
          getComputedStyle(material, '::before').backgroundColor,
          getComputedStyle(el.querySelector('button')!).color,
          getComputedStyle(material).color
        ].map(color),
        expected: ['track', 'thumb', 'text', 'active-text'].map((role) =>
          color(palette.getPropertyValue('--cc-segment-' + role))
        )
      }
    })
    expect(colors.actual).toEqual(colors.expected)
    const current = page.locator('.project-switch__button[aria-pressed="true"]')
    const other = page.locator('.project-switch__button[aria-pressed="false"]')
    const text = (tab: Locator) => tab.evaluate((el) => getComputedStyle(el).color)
    await other.hover()
    await other.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
    expect(await text(current)).toEqual(await text(other))
  }
)

it('scrolls overflowing projects inside the sidebar', async () => {
  const { page, application } = await mountSidebar(9)

  const projectsHeader = page.locator('.project-sidebar__section-header')
  const projectsLabel = projectsHeader.locator('.project-sidebar__label')
  const addProjectButton = projectsHeader.getByRole('button', { name: '添加项目' })
  const [headerBox, labelBox, addProjectBox] = await Promise.all([
    projectsHeader.boundingBox(),
    projectsLabel.boundingBox(),
    addProjectButton.boundingBox()
  ])
  if (!headerBox || !labelBox || !addProjectBox) {
    throw new Error('Projects heading geometry is not measurable.')
  }
  expect((await addProjectButton.locator('svg').boundingBox())?.width).toBe(16)
  expect(addProjectBox.x).toBeGreaterThan(labelBox.x + labelBox.width + 100)
  expect(addProjectBox.x + addProjectBox.width).toBeCloseTo(headerBox.x + headerBox.width, 0)

  const projectList = page.locator('.project-list')
  const initialGeometry = await projectList.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    scrollTop: element.scrollTop
  }))
  expect(initialGeometry.scrollHeight).toBeGreaterThan(initialGeometry.clientHeight)
  expect(initialGeometry.scrollTop).toBe(0)

  const branchRows = projectList.locator('.default-branch-selector')
  const branchRow = branchRows.first()
  const otherRow = branchRows.nth(1)
  const arrowOpacity = (row: Locator) =>
    row
      .locator('.default-branch-selector__toggle')
      .evaluate((button) => getComputedStyle(button).opacity)
  await branchRow.getByRole('button', { name: '切换到默认工作区 main' }).click()
  await branchRow.locator('[aria-current="page"]').waitFor()
  await branchRow.hover()
  expect(await arrowOpacity(branchRow)).toBe('1')
  await otherRow.hover()
  expect(await arrowOpacity(branchRow)).toBe('0')
  expect(await arrowOpacity(otherRow)).toBe('1')
  await projectsLabel.hover()
  expect(await arrowOpacity(branchRow)).toBe('0')
  expect(await arrowOpacity(otherRow)).toBe('0')
  const arrow = branchRow.locator('.default-branch-selector__toggle')
  await arrow.focus()
  await arrow.press('Enter')
  expect(await arrowOpacity(branchRow)).toBe('1')
  await page.keyboard.press('Escape')
  await arrow.and(page.locator(':focus')).waitFor()
  expect(await arrowOpacity(branchRow)).toBe('1')
  await projectList.evaluate((list) => {
    list.scrollTop = 0
  })
  const readBranchLayout = () =>
    branchRow.evaluate((row) => {
      const bounds = row.getBoundingClientRect()
      const arrow = row.querySelector('.default-branch-selector__toggle')!.getBoundingClientRect()
      return { width: bounds.width, right: bounds.right, arrowX: arrow.x }
    })
  const overflowingLayout = await readBranchLayout()
  await page.locator('#project-sidebar').screenshot({ path: output + '/overflow.png' })

  await projectList.hover()
  await page.mouse.wheel(0, 360)

  const scrollTop = await pollUntilState({
    description: 'project list to scroll after a wheel gesture',
    observe: () => projectList.evaluate((element) => element.scrollTop),
    accept: (value) => value > 0,
    timeoutMs: 5_000
  })
  expect(scrollTop).toBeGreaterThan(0)
  await page.getByRole('button', { name: '添加项目' }).waitFor()

  await expectBranchFormToFit(page, projectList)

  // Leave just enough room for the projects without a vertical scrollbar.
  const extraHeight = initialGeometry.scrollHeight - initialGeometry.clientHeight + 12
  const [width, height] = await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.getContentSize()
  )
  await setElectronContentSize(application, { width, height: height + extraHeight })
  await page.waitForFunction(() => {
    const list = document.querySelector('.project-list')!
    return list.clientHeight === list.scrollHeight
  })
  expect(await readBranchLayout()).toEqual(overflowingLayout)
  const actionCenter = await centerX(addProjectButton)
  expect(await centerX(arrow)).toBeCloseTo(actionCenter, 0)
  expect(await centerX(page.getByRole('button', { name: '项目样式' }))).toBeCloseTo(actionCenter, 0)
  const segmentRight = await page
    .getByRole('radiogroup')
    .evaluate((el) => el.getBoundingClientRect().right)
  expect(overflowingLayout.right).toBeCloseTo(segmentRight, 0)
  await expectBranchFormToFit(page, projectList)
}, 30_000)

it('keeps the workspace branch icon before the name as the switcher appears in each layout', async () => {
  const { page } = await mountSidebar(1)
  const workspace = page.getByRole('button', { name: '切换到默认工作区 main' })
  const icon = workspace.locator('.workspace-row__branch')
  const name = workspace.locator('.workspace-row__name')
  const switcher = page.getByRole('button', { name: '选择默认工作区分支 main' })
  for (const style of ['树状', '标签', '下拉框'] as const) {
    if (style !== '树状') await selectProjectStyle(page, style)
    await page.locator('.project-sidebar__section-header').hover()
    await page.locator('#sidebar-projects[data-style-enter]').waitFor({ state: 'detached' })
    expect(await icon.isVisible()).toBe(true)
    const box = await icon.boundingBox()
    const label = await name.boundingBox()
    expect(box!.x + box!.width).toBeLessThan(label!.x)
    expect(box!.y + box!.height / 2).toBeCloseTo(label!.y + label!.height / 2, 0)
    expect(await switcher.evaluate((el) => getComputedStyle(el).opacity)).toBe('0')
    await icon.hover()
    expect(await switcher.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    expect(await name.boundingBox()).toEqual(label)
    expect(await icon.boundingBox()).toEqual(box)
  }
}, 30_000)

it.each(['light', 'dark'] as const)(
  'uses a shaded hover without moving project actions or changing selection in %s',
  async (theme) => {
    const { page } = await mountSidebar(2, '树状', theme)
    expect(await page.locator('html').getAttribute('data-theme')).toBe(theme)
    const current = page.locator('.project-card__header[data-current] .project-card__name')
    const selected = await current.textContent()
    const header = page.locator('.project-card__header:not([data-current])').first()
    const title = header.locator('.project-card__name')
    const actions = header.locator('.project-card__actions')
    const hover = page.locator('.project-list__hover')
    const before = await title.boundingBox()
    const target = await actions.boundingBox()
    await title.hover()
    await hover.waitFor()
    const surface = await hover.evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((animation) => animation.finished))
      const style = getComputedStyle(el)
      const rgb = (target: Element) =>
        getComputedStyle(target).backgroundColor.match(/\d+/g)!.slice(0, 3).map(Number)
      const sidebar = rgb(el.closest('.project-sidebar__motion-surface')!)
      return {
        opacity: style.opacity,
        shadow: style.boxShadow,
        hitTest: style.pointerEvents,
        change: rgb(el).map((value, index) => value - sidebar[index]!)
      }
    })
    expect(surface.opacity).toBe('1')
    expect(surface.hitTest).toBe('none')
    expect(surface.shadow).not.toBe('none')
    for (const channel of surface.change) {
      if (theme === 'light') expect(channel).toBeLessThan(0)
      else expect(channel).toBeGreaterThan(0)
    }
    await actions.hover()
    expect(await current.textContent()).toBe(selected)
    expect(await actions.boundingBox()).toEqual(target)
    expect(await title.boundingBox()).toEqual(before)
    await page.locator('.project-sidebar__section-header').hover()
    await hover.waitFor({ state: 'hidden' })
    expect(await title.boundingBox()).toEqual(before)
  },
  30_000
)

it('keeps wrapped project tabs in place when selection moves to another row', async () => {
  const { page } = await mountSidebar(4, '标签')
  const tabs = page.locator('.project-switch__tab .project-switch__button')
  const bounds = () =>
    tabs.evaluateAll((buttons) =>
      buttons.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect()
        return { x, y, width, height }
      })
    )
  const indicator = page.locator('.project-switch__selection')
  expect(await indicator.count()).toBe(1)
  const original = await indicator.evaluateHandle((element) => element)
  expect(await indicator.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    'rgb(255, 255, 255)'
  )
  const before = await bounds()
  expect(before.at(-1)!.y).toBeGreaterThan(before[0]!.y)
  await tabs.last().click()
  await tabs.last().and(page.locator('[aria-pressed=true]')).waitFor()
  expect(await bounds()).toEqual(before)
  expect(await indicator.evaluate((element, start) => element === start, original)).toBe(true)
  await original.dispose()
  const expectFit = (target: (typeof before)[number]) =>
    pollUntilState({
      description: 'the shared project background to fit the selected tab after wrapping',
      observe: () => indicator.boundingBox(),
      accept: (box) =>
        !!box &&
        (['x', 'y', 'width', 'height'] as const).every(
          (dimension) => Math.abs(box[dimension] - target[dimension]) < 0.5
        ),
      timeoutMs: 5000
    })
  await expectFit(before.at(-1)!)
  await page.locator('.project-switch').evaluate((el) => {
    el.style.maxWidth = '120px'
  })
  const wrapped = (await bounds()).at(-1)!
  expect(wrapped.y).toBeGreaterThan(before.at(-1)!.y)
  await expectFit(wrapped)
}, 30_000)

it('shares the trailing tree action space with the pin without shortening the project name', async () => {
  const { page } = await mountSidebar(2)
  const header = page.locator('.project-card__header').first()
  const title = header.locator('.project-card__select')
  const name = title.locator('.project-card__name')
  const textBounds = () =>
    name.evaluate((el) => {
      const { x, width } = el.getBoundingClientRect()
      return { x, width }
    })
  const pin = header.locator('.sidebar-pin')
  const menu = header.locator('.project-card__actions')
  const before = await textBounds()
  const expectSlot = async (visible: Locator, hidden: Locator) => {
    await pollUntilState({
      description: 'tree pin and menu to alternate in the same slot',
      observe: () =>
        Promise.all(
          [visible, hidden].map((item) => item.evaluate((el) => getComputedStyle(el).opacity))
        ),
      accept: ([shown, concealed]) => shown === '1' && concealed === '0',
      timeoutMs: 5_000
    })
    expect(await textBounds()).toEqual(before)
  }
  await title.click({ button: 'right' })
  await page.getByRole('menuitem', { name: '置顶', exact: true }).click()
  await page.locator('.project-sidebar__section-header').hover()
  await expectSlot(pin, menu)
  expect(await centerX(pin)).toBeCloseTo(await centerX(menu), 0)
  await title.hover()
  await expectSlot(menu, pin)
  await title.click({ button: 'right' })
  await page.getByRole('menuitem', { name: '取消置顶', exact: true }).click()
  await pin.waitFor({ state: 'detached' })
}, 30_000)

it('keeps project reorder direct while neighboring cards spring into the authoritative order', async () => {
  const { page } = await mountSidebar(3)
  const initialNames = await page.locator('.project-card__name').allTextContents()
  expect(initialNames).toHaveLength(3)
  const targetName = initialNames[0]!
  const sourceName = initialNames.at(-1)!
  const targetCard = page.getByRole('group', { name: `项目 ${targetName}` })
  const sourceCard = page.getByRole('group', { name: `项目 ${sourceName}` })
  const sourceTitle = page.getByRole('button', { name: sourceName, exact: true })
  const targetBox = await targetCard.boundingBox()
  const sourceBox = await sourceTitle.boundingBox()
  if (!targetBox || !sourceBox) throw new Error('Project reorder cards are not measurable.')

  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, targetBox.y + 1)

  const directOffset = await pollUntilState({
    description: 'dragged project card to follow the pointer directly',
    observe: () =>
      sourceCard.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).getPropertyValue('--project-reorder-y') || '0')
      ),
    accept: (offset) => Math.abs(offset) > 20,
    timeoutMs: 5_000
  })
  const neighborOffset = await pollUntilState({
    description: 'neighboring project card to spring toward the open slot',
    observe: () =>
      targetCard.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).getPropertyValue('--project-reorder-y') || '0')
      ),
    accept: (offset) => Math.abs(offset) > 0.5,
    timeoutMs: 5_000
  })
  expect(Math.abs(directOffset)).toBeGreaterThan(20)
  expect(Math.abs(neighborOffset)).toBeGreaterThan(0.5)

  await page.mouse.up()

  const reorderedNames = await pollUntilState({
    description: 'authoritative project order to reach the sidebar',
    observe: () => page.locator('.project-card__name').allTextContents(),
    accept: (names) => names.join('|') === [sourceName, ...initialNames.slice(0, -1)].join('|'),
    timeoutMs: 5_000
  })
  expect(reorderedNames).toEqual([sourceName, ...initialNames.slice(0, -1)])

  const settledOffsets = await pollUntilState({
    description: 'project cards to settle at the authoritative layout',
    observe: () =>
      page
        .locator('.project-card')
        .evaluateAll((cards) =>
          cards.map((card) =>
            Number.parseFloat(getComputedStyle(card).getPropertyValue('--project-reorder-y') || '0')
          )
        ),
    accept: (offsets) => offsets.every((offset) => Math.abs(offset) < 0.05),
    timeoutMs: 5_000
  })
  expect(settledOffsets.every((offset) => Math.abs(offset) < 0.05)).toBe(true)
}, 30_000)

async function expectBranchFormToFit(page: Page, projectList: Locator): Promise<void> {
  const lastProject = projectList.getByRole('group', { name: /^项目 / }).last()
  const trigger = lastProject.getByRole('button', { name: '新建分支工作区' })
  const readScrollGeometry = () =>
    projectList.evaluate((list) => ({
      width: list.clientWidth,
      horizontalOverflow: list.scrollWidth - list.clientWidth,
      height: list.scrollHeight,
      top: list.scrollTop
    }))
  await projectList.evaluate((list) => {
    list.scrollTop = list.scrollHeight
  })
  const beforeOpen = await readScrollGeometry()
  await trigger.click()
  const form = page.getByRole('dialog', { name: '新建分支工作区' })
  await page
    .locator('.branch-workspace-surface[data-branch-workspace-spring-state="open"]')
    .waitFor()

  expect(await readScrollGeometry()).toEqual({ ...beforeOpen, horizontalOverflow: 0 })
  const submit = form.getByRole('button', { name: '创建 Worktree' })
  expect(
    await submit.evaluate((button) => {
      const rect = button.getBoundingClientRect()
      return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.bottom - 1))
    })
  ).toBe(true)
  await page.keyboard.press('Escape')
  expect(await trigger.evaluate((button) => button === document.activeElement)).toBe(true)
  await page.locator('.branch-workspace-surface').waitFor({ state: 'detached' })
}

it.each(['light', 'dark'] as const)(
  'keeps session rows compact and reveals the workspace on hover and keyboard focus in %s',
  async (theme) => {
    const { page } = await mountSidebar(3, '标签', theme, 40)
    await showSettledSessions(page)
    const list = page.getByRole('region', { name: '会话' })
    const row = list.getByRole('button', { name: 'Agent 1.1 · Project 0 / main', exact: true })
    expect(await row.textContent()).toBe('Agent 1.1')
    expect(await row.locator('.agent-provider-icon').isVisible()).toBe(true)
    const box = await row.boundingBox()
    expect(box!.height).toBe(30)
    await row.hover()
    const tip = page.getByRole('tooltip')
    await tip.filter({ hasText: 'Project 0 / main' }).waitFor()
    expect(await tip.textContent()).toBe('Project 0 / main')
    await page.locator('.cc-tooltip-content').evaluate(async (el) => {
      await Promise.allSettled(el.getAnimations().map((animation) => animation.finished))
    })
    expect(await row.boundingBox()).toEqual(box)
    await page.screenshot({
      path: output + '/session-info-' + theme + '.png',
      clip: { x: 0, y: 0, width: 590, height: 410 },
      scale: 'css'
    })
    await page.mouse.move(620, 420)
    await tip.waitFor({ state: 'hidden' })
    await row.focus()
    await page.keyboard.press('Tab')
    await tip.waitFor()
    expect(await tip.textContent()).toBe('Project 0 / main')
    await page.keyboard.press('Escape')
    await tip.waitFor({ state: 'hidden' })
    expect(await list.locator(':focus').textContent()).toBe('Agent 1.2')
    await list.locator('.sidebar-session').last().focus()
    expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  }
)

it('holds the Projects and Sessions control still through a reversible view change', async () => {
  const { page } = await mountSidebar(10, '树状', 'light', 2)
  const bar = page.locator('#project-sidebar .elastic-segment')
  const projects = page.locator('#sidebar-projects .project-list')
  const sessions = page.getByRole('region', { name: '会话' })
  const bounds = await bar.boundingBox()
  await projects.evaluate((el) => el.scrollTo(0, 140))
  const transition = await bar.evaluate(async (el) => {
    const [projects, sessions] = el.querySelectorAll('button')
    const body = document.getElementById('sidebar-projects')!
    const start = body.getBoundingClientRect()
    const visibleFraction = () => (body.getBoundingClientRect().right - start.left) / start.width
    const nextFrame = () => new Promise(requestAnimationFrame)
    sessions!.click()
    await nextFrame()
    const top = el.getBoundingClientRect().top
    const inert = body.inert
    while (visibleFraction() === 1 && body.getAnimations().length) await nextFrame()
    const before = visibleFraction()
    projects!.click()
    await Promise.resolve()
    const restored = !body.inert && document.getElementById('sidebar-sessions')?.inert
    const after = visibleFraction()
    await Promise.allSettled(body.getAnimations().map((animation) => animation.finished))
    return { before, after, restored, inert, top }
  })
  expect(transition.top).toBe(bounds!.y)
  expect(transition.inert && transition.restored).toBe(true)
  expect(transition.before).toBeGreaterThan(0)
  expect(transition.before).toBeLessThan(1)
  expect(transition.after).toBeCloseTo(transition.before, 1)
  await bar.getByRole('radio', { name: '会话' }).click()
  await sessions.waitFor()
  expect(await bar.boundingBox()).toEqual(bounds)
  await sessions.evaluate((list) => list.scrollTo(0, 60))
  await page.locator('#sidebar-projects').waitFor({ state: 'hidden' })
  const visible = await bar.evaluate(async (el) => {
    el.querySelector('button')!.click()
    await Promise.resolve()
    return getComputedStyle(document.getElementById('sidebar-projects')!).visibility
  })
  expect(visible).toBe('visible')
  await page.locator('#sidebar-sessions').waitFor({ state: 'hidden' })
  expect(await page.locator('#sidebar-sessions').getAttribute('inert')).toBe('')
  expect(await projects.evaluate((list) => list.scrollTop)).toBe(140)
  expect(await bar.boundingBox()).toEqual(bounds)
  await bar.getByRole('radio', { name: '会话' }).click()
  expect(await sessions.evaluate((list) => list.scrollTop)).toBe(60)
})

it('uses short draggable thumbs without moving either list when overflow changes', async () => {
  const { page, application } = await mountSidebar(10, '树状', 'light', 2)
  const sidebar = page.locator('#project-sidebar')
  for (const id of ['projects', 'sessions']) {
    if (id === 'sessions') await showSettledSessions(page)
    const list =
      id === 'projects'
        ? sidebar.locator('#sidebar-projects .project-list')
        : sidebar.locator('#sidebar-sessions')
    const thumb = list.locator('.sidebar-scrollbar__thumb')
    await thumb.waitFor()
    const area = (await list.boundingBox())!
    const start = (await thumb.boundingBox())!
    expect(start.width).toBe(6)
    expect(start.height).toBeLessThanOrEqual(area.height / 3)
    expect(start.x + start.width).toBeLessThan((await sidebar.boundingBox())!.width)
    await page.mouse.move(start.x + 3, start.y + 5)
    await page.mouse.down()
    await page.mouse.move(start.x + 3, area.y + area.height - 1, { steps: 5 })
    await page.mouse.up()
    expect(
      await list.evaluate((el) => el.scrollTop + el.clientHeight - el.scrollHeight)
    ).toBeCloseTo(0, 0)
    await list.evaluate(async (el) => {
      await Promise.allSettled(el.getAnimations().map((animation) => animation.finished))
    })
    await sidebar.screenshot({ path: output + '/views-' + id + '.png', scale: 'css' })
    const end = (await thumb.boundingBox())!
    expect(end.y + end.height).toBeCloseTo(area.y + area.height - 3, 0)
  }
  const list = sidebar.locator('#sidebar-sessions')
  const row = list.locator('.sidebar-session').first()
  const width = (await row.boundingBox())!.width
  await setElectronContentSize(application, { width: 1100, height: 900 })
  await list.locator('.sidebar-scrollbar__thumb').waitFor({ state: 'hidden' })
  expect((await row.boundingBox())!.width).toBe(width)
})

it.each(['light', 'dark'] as const)(
  'opens sidebar menus at the pointer with a common action size in %s',
  async (theme) => {
    const { page } = await mountSidebar(3, '树状', theme, 1)
    const sidebar = page.locator('#project-sidebar')
    const row = sidebar.locator('.project-card__select').first()
    const branch = sidebar.locator('.default-branch-selector__toggle').first()
    const sizes = new Set<number>()
    for (const [trigger, name, button] of [
      [sidebar.getByRole('button', { name: '项目样式' }), 'style', 'left'],
      [row, 'project', 'right'],
      [sidebar.locator('.project-card__actions').first(), 'more', 'left'],
      [branch, 'branches', 'left']
    ] as const) {
      await page.locator('.sidebar-popover').waitFor({ state: 'detached' })
      const origin = (await trigger.boundingBox())!
      const position = { x: Math.floor(origin.x) + 9, y: Math.floor(origin.y) + 10 }
      await page.mouse.click(position.x, position.y, { button })
      const surface = page.locator('.sidebar-popover')
      await surface.waitFor()
      const box = await surface.evaluate((el: HTMLElement) => ({
        x: el.offsetLeft,
        y: el.offsetTop
      }))
      expect(box).toEqual(position)
      await page.locator('.sidebar-popover[data-surface-motion-state="open"]').waitFor()
      const option = surface.locator('button:enabled').first()
      sizes.add(await option.evaluate((el) => el.clientHeight))
      await page.screenshot({
        path: output + '/menu-' + name + '-' + theme + '.png',
        clip: { x: 0, y: 0, width: 600, height: 600 },
        scale: 'css'
      })
      await page.keyboard.press('Escape')
      await trigger.and(page.locator(':focus')).waitFor()
    }
    expect(sizes.size).toBe(1)
  },
  30_000
)

it.each(['light', 'dark'] as const)(
  'keeps the whole registry and a stable project search field when switching layouts in %s',
  async (theme) => {
    const { page, application } = await mountSidebar(18, '树状', theme)
    const tree = page.locator('.project-card__select .project-card__name')
    const projects = await tree.allTextContents()
    await selectProjectStyle(page, '标签')
    const tabs = page.locator('.project-switch__name')
    expect(await tabs.allTextContents()).toEqual(projects)
    await tabs.last().click()
    const active = page.locator('.project-switch__button[aria-pressed="true"]')
    await active.filter({ hasText: 'Project 17' }).waitFor()
    await selectProjectStyle(page, '下拉框')
    await setElectronContentSize(application, { width: 1000, height: 480 })
    const picker = page.getByRole('button', { name: '切换项目 · Project 17', exact: true })
    await picker.click()
    const popup = page.getByRole('dialog', { name: '切换项目', exact: true })
    await page.locator('.sidebar-popover[data-surface-motion-state="open"]').waitFor()
    const choices = popup.locator('.sidebar-popover__results button')
    expect((await choices.allTextContents()).sort()).toEqual([...projects].sort())
    expect(await popup.locator('[aria-current=true]').textContent()).toBe('Project 17')
    const search = popup.getByRole('searchbox')
    const bounds = await search.boundingBox()
    const thumb = popup.locator('.sidebar-scrollbar__thumb')
    expect(await thumb.isVisible()).toBe(true)
    await page.screenshot({
      path: output + '/picker-' + theme + '.png',
      clip: { x: 0, y: 0, width: 510, height: 480 },
      scale: 'css'
    })
    await search.press('ArrowUp')
    await choices.last().and(page.locator(':focus')).waitFor()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowUp')
    await search.and(page.locator(':focus')).waitFor()
    await search.fill('no match')
    await popup.getByRole('status').waitFor()
    await thumb.waitFor({ state: 'hidden' })
    expect(await search.boundingBox()).toEqual(bounds)
    await search.press('Escape')
    await page.keyboard.press('Enter')
    await search.and(page.locator(':focus')).waitFor()
    expect(await search.inputValue()).toBe('')
    expect(await choices.count()).toBe(projects.length)
    await page.locator('.sidebar-popover[data-surface-motion-state="open"]').waitFor()
    const keyboardBounds = await search.boundingBox()
    expect(keyboardBounds!.x).toBeLessThan(bounds!.x)
    await search.fill('PROJECT 14')
    expect(await choices.allTextContents()).toEqual(['Project 14'])
    await thumb.waitFor({ state: 'hidden' })
    expect(await search.boundingBox()).toEqual(keyboardBounds)
    await search.press('Enter')
    await page
      .getByRole('button', { name: '切换项目 · Project 14' })
      .and(page.locator(':focus'))
      .waitFor()
    await selectProjectStyle(page, '标签')
    expect(await tabs.allTextContents()).toEqual(projects)
    await active.filter({ hasText: 'Project 14' }).waitFor()
    await pollUntilState({
      description: 'the active tab to be visible after scrolling across many projects',
      observe: () =>
        active.evaluate((el) => {
          const scroller = el.closest('.project-switch')!.getBoundingClientRect()
          const rect = el.getBoundingClientRect()
          return rect.top >= scroller.top && rect.bottom <= scroller.bottom
        }),
      accept: Boolean,
      timeoutMs: 5000
    })
  },
  30_000
)
