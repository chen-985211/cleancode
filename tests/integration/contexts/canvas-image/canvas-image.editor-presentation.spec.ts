// @vitest-environment node
import { join } from 'node:path'
import type {} from '../../../fixtures/presentation/canvasImageEditor'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
import { setElectronContentSize } from '../../../support/e2eWindow'

const directory = 'test-results/canvas-image'
const host = useElectronComponentWindow(undefined, {
  directory,
  scope:
    'English dark editor at 460px; draft retention, retry, keyboard focus and control geometry.'
})
beforeAll(() => assertElectronRunsInBackground(host.application))
it('retains the visible crop after a failed write and restores keyboard focus after retry', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 460, height: 520 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html')
  await page.locator('html[data-theme="dark"]').waitFor()
  const opener = page.getByRole('button', { name: 'Open image' })
  await opener.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Edit canvas image' })
  await dialog.getByRole('button', { name: 'Crop' }).click()
  const stage = (await dialog.locator('canvas').boundingBox())!
  await page.mouse.move(stage.x + 15, stage.y + 20)
  await page.mouse.down()
  await page.mouse.move(stage.x + stage.width * 0.7, stage.y + stage.height * 0.7)
  await page.mouse.up()
  const save = dialog.getByRole('button', { name: 'Save', exact: true })
  await save.click()
  await dialog.getByRole('alert').waitFor()
  const dimensions = await dialog.boundingBox()
  expect(dimensions!.width).toBeLessThanOrEqual(460)
  const buttons = await dialog.getByRole('button').all()
  for (const button of buttons) {
    const rect = (await button.boundingBox())!
    expect(rect.x).toBeGreaterThanOrEqual(dimensions!.x)
    expect(rect.x + rect.width).toBeLessThanOrEqual(dimensions!.x + dimensions!.width)
  }
  await dialog.screenshot({ path: join(directory, 'editor-retry-dark.png') })
  await save.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.textContent === 'Open image')
  const attempts = await page.evaluate(() => window.canvasImageSaveAttempts)
  expect(attempts).toHaveLength(2)
  expect(attempts[0]!.crop.x).toBeGreaterThan(0)
  expect(attempts[1]).toEqual(attempts[0])
})
