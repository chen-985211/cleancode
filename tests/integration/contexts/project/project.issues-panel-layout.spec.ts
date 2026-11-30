import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
import type {} from '../../../fixtures/presentation/projectIssues'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import { setElectronContentSize } from '../../../support/e2eWindow'

describe('project issues panel in Electron', () => {
  const output = 'test-results/project-issues-layout'
  const host = useElectronComponentWindow(
    { CLEANCODE_RASTER_WINDOW_MODE: undefined },
    {
      directory: output,
      scope: 'Production issues panel with a fixture repository and local issues.'
    }
  )
  beforeAll(() => assertElectronRunsInBackground(host.application))

  async function resizeWindow(width: number, visibleColumns: number) {
    await setElectronContentSize(host.application, { width, height: 681 })
    await host.page.waitForFunction(
      ({ width, visibleColumns }) => {
        const columns = document.querySelector('.project-issues__columns')
        return (
          innerWidth >= width &&
          columns &&
          [...columns.children].filter((column) => getComputedStyle(column).display !== 'none')
            .length === visibleColumns
        )
      },
      { width, visibleColumns }
    )
  }

  async function openIssues(disabled: boolean) {
    const page = host.page
    await page.goto(
      host.baseUrl +
        'tests/fixtures/presentation/projectIssues.html' +
        (disabled ? '?disabled' : '')
    )
    await page.getByRole('button', { name: '任务', exact: true }).click()
    await page.locator('.task-surface[data-surface-motion-state="open"]').waitFor()
    return page.getByRole('complementary', { name: '任务', exact: true })
  }

  it('keeps the repository editor in the header and the list still at all three content widths', async () => {
    const panel = await openIssues(true)
    await panel.getByRole('alert').waitFor()
    for (const [width, columns] of [
      [1280, 3],
      [1008, 2],
      [720, 1]
    ]) {
      await resizeWindow(width, columns)
      const list = panel.locator('.project-issues__list')
      const before = await list.boundingBox()
      expect(before).not.toBeNull()
      await panel.getByRole('button', { name: 'fixture/issues', exact: true }).click()
      const repositoryInput = panel.getByRole('textbox', { name: 'GitHub 仓库', exact: true })
      await repositoryInput.waitFor()
      expect(await repositoryInput.evaluate((element) => Boolean(element.closest('header')))).toBe(
        true
      )
      const during = await list.boundingBox()
      expect(during).toEqual(before)
      const controlsFitHeader = await panel.locator('header').evaluate((header) => {
        const bounds = header.getBoundingClientRect()
        return [...header.querySelectorAll('button, input, a')].every((control) => {
          const rect = control.getBoundingClientRect()
          return rect.left >= bounds.left && rect.right <= bounds.right
        })
      })
      expect(controlsFitHeader).toBe(true)
      await panel.screenshot({
        path: `${output}/inline-repository-${width}.png`
      })
      await repositoryInput.press('Escape')
      await repositoryInput.waitFor({ state: 'hidden' })
      expect(await list.boundingBox()).toEqual(before)
    }
    await panel.getByRole('button', { name: 'fixture/issues', exact: true }).click()
    const input = panel.getByRole('textbox', { name: 'GitHub 仓库', exact: true })
    await input.fill('discard/repo')
    const search = panel.getByRole('searchbox')
    await search.click()
    await input.waitFor({ state: 'hidden' })
    expect(await search.evaluate((element) => document.activeElement === element)).toBe(true)
    await panel.getByRole('button', { name: 'fixture/issues', exact: true }).click()
    expect(await input.inputValue()).toBe('fixture/issues')
  }, 30_000)

  it('anchors the label menu to its selector and the hover highlight to the actual row', async () => {
    const page = host.page
    const panel = await openIssues(false)
    await resizeWindow(1008, 2)
    await panel.getByRole('button', { name: 'Fix terminal resizing', exact: true }).waitFor()
    const selectorSurfaces = await page.locator('.project-issues__select').evaluateAll((elements) =>
      elements.map((element) => {
        const style = getComputedStyle(element)
        return {
          borderWidth: style.borderTopWidth,
          border: style.borderTopColor,
          background: style.backgroundColor
        }
      })
    )
    expect(selectorSurfaces).toHaveLength(2)
    for (const surface of selectorSurfaces) {
      expect(surface.borderWidth).toBe('1px')
      expect(surface.border).not.toBe('rgba(0, 0, 0, 0)')
      expect(surface.background).not.toBe('rgba(0, 0, 0, 0)')
    }
    await panel.screenshot({ path: `${output}/list.png` })
    await page.getByRole('button', { name: '标签', exact: true }).click()
    const labels = page.getByRole('menu', { name: '标签', exact: true })
    await page.locator('.project-issues-menu[data-surface-motion-state="open"]').waitFor()
    expect(
      await labels.getByRole('menuitemradio', { name: '全部标签' }).getAttribute('aria-checked')
    ).toBe('true')
    const highlight = labels.locator('.menu-option-highlight-motion')
    expect(await highlight.getAttribute('data-visible')).not.toBe('true')
    const menuBounds = await labels.boundingBox()
    const triggerBounds = await page
      .getByRole('button', { name: '标签', exact: true })
      .boundingBox()
    expect(menuBounds!.y).toBeCloseTo(triggerBounds!.y + triggerBounds!.height + 6, 0)
    expect(await labels.evaluate((element) => getComputedStyle(element).position)).toBe('fixed')
    await page.screenshot({ path: `${output}/label-menu.png` })
    await labels.getByRole('menuitemradio', { name: 'bug', exact: true }).click()
    expect(await page.getByRole('button', { name: '标签', exact: true }).textContent()).toBe('bug')
    await page.getByRole('button', { name: '标签', exact: true }).click()
    await page.locator('.project-issues-menu[data-surface-motion-state="open"]').waitFor()
    expect(await highlight.getAttribute('data-visible')).not.toBe('true')
    const allLabels = labels.getByRole('menuitemradio', { name: '全部标签' })
    await allLabels.hover()
    await labels
      .locator('.menu-option-highlight-motion[data-visible="true"][data-motion-state="idle"]')
      .waitFor()
    const rowBounds = await allLabels.boundingBox()
    const highlightBounds = await highlight.boundingBox()
    expect(highlightBounds!.y).toBeCloseTo(rowBounds!.y, 0)
    expect(highlightBounds!.height).toBeCloseTo(rowBounds!.height, 0)
    expect(
      await labels
        .getByRole('menuitemradio', { name: 'bug', exact: true })
        .getAttribute('aria-checked')
    ).toBe('true')
    await page.screenshot({ path: `${output}/menu-hover.png` })
    await page.getByRole('button', { name: '标签', exact: true }).hover()
    expect(await highlight.getAttribute('data-visible')).not.toBe('true')
    await labels.press('Escape')
  }, 30_000)
})
