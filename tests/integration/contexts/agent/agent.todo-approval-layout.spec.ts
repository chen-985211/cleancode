// @vitest-environment node
import { join } from 'node:path'
import type {} from '../../../fixtures/presentation/todoApproval'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
const directory = 'test-results/todo-merge-approval'
const host = useElectronComponentWindow(undefined, {
  directory,
  scope:
    'Production merge approval in a fixed-height Agent console, 60 rows, keyboard and pointer decisions.'
})
beforeAll(() => assertElectronRunsInBackground(host.application))
it.each([
  ['zh-CN', 'light'],
  ['en', 'dark']
] as const)(
  'keeps the last row and decision buttons reachable in %s %s',
  // The first navigation also builds the isolated Vite cache for the Electron fixture.
  { timeout: 30_000 },
  async (locale, colorScheme) => {
    const page = host.page
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/todoApproval.html?' + locale)
    const card = page.locator('.agent-tool-approval-card')
    const button = card.getByRole('button', {
      name: locale === 'en' ? 'Cancel' : '确认合并',
      exact: true
    })
    await button.waitFor()
    const node = await page.locator('.agent-console').boundingBox()
    for (const control of await card.getByRole('button').all()) {
      const bounds = await control.boundingBox()
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(node!.y + node!.height)
    }
    const rows = card.getByRole('list')
    expect(await rows.getByRole('listitem').count()).toBe(60)
    expect(await rows.getByRole('listitem').first().textContent()).toContain(
      locale === 'en' ? 'screenshot' : '截图'
    )
    await rows.focus()
    await page.keyboard.press('End')
    await page.waitForFunction(() => {
      const list = document.querySelector('ul')!
      return list.scrollTop > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight - 2
    })
    await page.locator('.agent-console-node').screenshot({ path: join(directory, locale + '.png') })
    await button.click()
    expect(await page.evaluate(() => window.todoApprovalDecision)).toBe(
      locale === 'en' ? 'reject' : 'approve'
    )
  }
)
