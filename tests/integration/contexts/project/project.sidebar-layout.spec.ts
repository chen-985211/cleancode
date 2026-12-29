import type { Locator, Page } from 'playwright'
import { selectProjectStyle } from '../../../support/e2eProjectSidebar'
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

async function mountSidebar(projects: number) {
  await setElectronContentSize(host.application, { width: 1100, height: 640 })
  await host.page.goto(
    host.baseUrl +
      'tests/fixtures/presentation/applicationUpdate.html?state=idle&projects=' +
      projects
  )
  await selectProjectStyle(host.page, '树状')
  await host.page
    .locator('.project-card')
    .nth(projects - 1)
    .waitFor()
  return host
}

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
  expect(overflowingLayout.right).toBeCloseTo(headerBox.x + headerBox.width, 5)
  await expectBranchFormToFit(page, projectList)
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
