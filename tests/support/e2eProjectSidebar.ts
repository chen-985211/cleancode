import type { Page } from 'playwright'

type ProjectStyleLabel = '树状' | '标签' | '下拉框' | 'Tree'

// For geometry checks only. Interaction tests can click during the slide.
export async function showSettledSessions(page: Page) {
  await page.getByRole('radio', { name: '会话' }).click()
  await page.locator('#sidebar-projects').waitFor({ state: 'hidden' })
}

export async function selectProjectStyle(page: Page, style: ProjectStyleLabel) {
  const menu = style === 'Tree' ? 'Project style' : '项目样式'
  await page.getByRole('button', { name: menu, exact: true }).click()
  await page.getByRole('menuitemradio', { name: style, exact: true }).click()
  await page.getByRole('menu', { name: menu, exact: true }).waitFor({ state: 'hidden' })
}

// The menu becomes inaccessible before the workspace reaches its destination.
// Only settle the initial layout when a test needs a fixed point of reference.
export async function showSettledProjectStyle(page: Page, style: ProjectStyleLabel) {
  await selectProjectStyle(page, style)
  await page
    .locator('.sidebar-popover, #sidebar-projects[data-style-enter]')
    .first()
    .waitFor({ state: 'detached' })
}
