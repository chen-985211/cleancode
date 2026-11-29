import type { Locator, Page } from 'playwright'
import {
  closeElectronApp,
  createE2eWorkbench,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources
} from './e2eWorkbench'

export async function startProjectTodoScenario() {
  const workbench = await createE2eWorkbench('cleancode-project-todo')
  const resources: E2eScenarioResources = { workbench }
  onTestFinished(({ task }) =>
    teardownE2eScenario({
      resources,
      taskFailed: task.result?.state === 'fail',
      taskName: task.name
    })
  )

  async function launch() {
    const app = await launchApp(workbench)
    resources.electronApp = app
    const page = await app.firstWindow()
    resources.page = page
    await expectDesktopRuntime(page)
    return { app, page }
  }

  const desktop = await launch()
  await desktop.page.getByRole('button', { name: '添加项目', exact: true }).click()
  await desktop.page.getByRole('button', { name: '打开待办清单', exact: true }).waitFor()
  return {
    ...desktop,
    async restart() {
      await closeElectronApp(resources.electronApp!)
      resources.electronApp = undefined
      resources.page = undefined
      return launch()
    }
  }
}

export async function captureTodoWithReferences(page: Page) {
  await page.getByRole('button', { name: '打开待办清单' }).click()
  await page.getByRole('button', { name: '记一条' }).click()
  const title = page.getByRole('textbox', { name: '待办内容' })
  await title.fill('调整筛选栏')
  await title.evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'https://example.org/filter')
    const bytes = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6qUAAAAASUVORK5CYII='
      ),
      (c) => c.charCodeAt(0)
    )
    data.items.add(new File([bytes], 'filter.png', { type: 'image/png' }))
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data })
    )
  })
  await page.getByRole('img', { name: '粘贴的截图' }).waitFor()
  await title.press('Escape')
}

export async function checkIndividualTodoDrops(
  page: Page,
  agent: Locator,
  imagePath: string,
  waitForInput: (marker: string) => Promise<string>
) {
  const console = agent.locator('.agent-console')
  const input = agent.locator('.xterm-helper-textarea:focus')
  const options = { targetPosition: { x: 30, y: 60 }, steps: 12 }
  const link = page.getByRole('link', { name: 'https://example.org/filter' })
  await link.dragTo(console, options)
  await input.waitFor()
  await page.keyboard.type('after-link')
  const linkInput = await waitForInput('after-link')
  expect(linkInput.split('after-send').at(-1)).toBe(
    '\x1b[200~https://example.org/filter\x1b[201~\rafter-link'
  )
  await page.getByRole('button', { name: '放大查看截图' }).nth(2).dragTo(console, options)
  await input.waitFor()
  await page.keyboard.type('after-image')
  const imageInput = (await waitForInput('after-image')).split('after-link').at(-1)!
  expect(imageInput).toContain(imagePath)
  expect(imageInput.split('\x1b[200~')).toHaveLength(2)
  expect(imageInput.endsWith('\x1b[201~\rafter-image')).toBe(true)
}
