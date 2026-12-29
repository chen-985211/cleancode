import type { Page } from 'playwright'

export async function selectProjectStyle(page: Page, style: '树状' | '标签' | '下拉框' | 'Tree') {
  const menu = style === 'Tree' ? 'Project style' : '项目样式'
  await page.getByRole('button', { name: menu, exact: true }).click()
  await page.getByRole('menuitemradio', { name: style, exact: true }).click()
  await page.getByRole('menu', { name: menu, exact: true }).waitFor({ state: 'hidden' })
}
