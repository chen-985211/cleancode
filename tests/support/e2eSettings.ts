import type { Page } from 'playwright'
import { waitForWorkspaceInteractive } from './e2eSurfaceIsolation'

async function openSettings(page: Page) {
  await page.getByRole('button', { name: '设置', exact: true }).click()
  return page.getByRole('dialog', { name: '设置', exact: true })
}

async function closeSettings(page: Page, label: string) {
  await page.getByRole('button', { name: label, exact: true }).click()
  await page.locator('#application-settings-dialog').waitFor({ state: 'detached' })
  await waitForWorkspaceInteractive(page)
}

export async function selectTheme(page: Page, theme: 'dark' | 'light'): Promise<void> {
  const settings = await openSettings(page)
  await settings.getByRole('button', { name: '用户界面', exact: true }).click()
  await settings.getByRole('radio', { name: theme === 'light' ? '浅色' : '深色' }).click()
  await page.locator(`html[data-theme="${theme}"]`).waitFor()
  await closeSettings(page, '返回工作区')
}

export async function selectEnglish(page: Page): Promise<void> {
  const settings = await openSettings(page)
  await settings.getByRole('button', { name: '语言', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'English' }).click()
  await closeSettings(page, 'Back to workspace')
}
