// @vitest-environment node
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setElectronContentSize } from '../support/e2eWindow'
import {
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources
} from '../support/e2eWorkbench'

const source = 'export const greeting = "来自工作区"\n'

async function openWorkspaceFiles() {
  const resources: E2eScenarioResources = {}
  onTestFinished(({ task }) =>
    teardownE2eScenario({
      resources,
      taskFailed: task.result?.state === 'fail',
      taskName: task.name
    })
  )
  const workbench = await createE2eWorkbench('cleancode-workspace-files')
  resources.workbench = workbench
  const directory = join(workbench.projectDirectory, 'src')
  await mkdir(directory)
  await writeFile(join(directory, 'hello.ts'), source)
  const app = await launchApp(workbench)
  resources.electronApp = app
  const page = await app.firstWindow()
  resources.page = page
  await expectDesktopRuntime(page)
  await setElectronContentSize(app, { width: 1440, height: 800 })
  await page.getByRole('button', { name: '打开项目' }).click()
  const trigger = page.getByRole('button', { name: '文件', exact: true })
  await trigger.click()
  const files = page.getByRole('complementary', { name: '工作区文件' })
  return { app, page, trigger, files, directory }
}

it(
  'keeps an open file and its workspace listing in sync with external disk changes',
  async () => {
    const { files, directory, trigger } = await openWorkspaceFiles()
    expect(await files.getByRole('button', { name: '刷新文件' }).count()).toBe(0)
    await files.getByRole('searchbox').fill('hello')
    await files.getByRole('button', { name: 'src/hello.ts' }).click()
    const code = files.getByRole('tabpanel').locator('code')
    await code.locator('.hljs-keyword').first().waitFor()
    expect(await code.textContent()).toBe(source)
    await writeFile(join(directory, 'hello.ts'), 'export const edited = 1')
    await code.filter({ hasText: 'edited = 1' }).waitFor()
    await writeFile(join(directory, 'hello-again.ts'), 'export const latest = 2')
    await files.getByRole('button', { name: 'src/hello-again.ts', exact: true }).waitFor()
    await rename(join(directory, 'hello-again.ts'), join(directory, 'hello.ts'))
    await files
      .getByRole('button', { name: 'src/hello-again.ts', exact: true })
      .waitFor({ state: 'detached' })
    await code.filter({ hasText: 'latest = 2' }).waitFor()
    await rm(join(directory, 'hello.ts'))
    await files.getByRole('alert').waitFor()
    expect(await files.getByRole('tab', { selected: true }).getAttribute('title')).toBe(
      'src/hello.ts'
    )
    await writeFile(join(directory, 'hello.ts'), 'export const restored = 3')
    await code.filter({ hasText: 'restored = 3' }).waitFor()
    await files.getByRole('searchbox').fill('')
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await writeFile(join(directory, 'greeting.ts'), 'export const message = "你好"')
    await files.getByRole('button', { name: 'greeting.ts', exact: true }).waitFor()
    expect(
      await files.getByRole('button', { name: 'src', exact: true }).getAttribute('aria-expanded')
    ).toBe('true')
    await files.screenshot({ path: 'test-results/workspace-files-live/updated.png' })
    await files.getByRole('button', { name: '收起文件侧栏' }).click()
    await files.waitFor({ state: 'detached' })
    expect(await trigger.evaluate((button) => button === document.activeElement)).toBe(true)
  },
  electronScenarioTimeoutMs
)

it(
  'resizes the file panel against the canvas and keeps the current preview across widths',
  async () => {
    const { app, page, files } = await openWorkspaceFiles()
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await files.getByRole('button', { name: 'hello.ts' }).click()
    const preview = files.getByRole('tabpanel')
    await preview.locator('.hljs-keyword').first().waitFor()
    const handle = files.getByRole('separator', { name: '调整文件侧栏宽度' })
    await handle.waitFor()
    const panelWidth = () => files.evaluate((el) => el.getBoundingClientRect().width)
    async function dragToWidth(width: number) {
      const grip = (await handle.boundingBox())!
      const x = grip.x + grip.width / 2
      const y = grip.y + grip.height / 2
      const delta = (await panelWidth()) - width
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + delta, y, { steps: 4 })
      await page.mouse.up()
    }

    const maximum = Number(await handle.getAttribute('aria-valuemax'))
    await dragToWidth(maximum + 36)
    expect(await panelWidth()).toBe(maximum)
    const wide = (await files.boundingBox())!
    const navigation = (await page.locator('.project-sidebar-column').boundingBox())!
    const settings = (await page.locator('.app-shell__settings').boundingBox())!
    expect(wide.x - navigation.x - navigation.width).toBeGreaterThanOrEqual(336)
    expect(settings.x + settings.width).toBeLessThan(wide.x)
    await files.getByRole('searchbox').waitFor()
    await page.emulateMedia({ colorScheme: 'light' })
    await page.locator('html[data-theme="light"]').waitFor()
    await handle.hover()
    await page.screenshot({ path: 'test-results/workspace-files-resize/wide.png' })

    await page.getByRole('button', { name: '收起侧边栏', exact: true }).click()
    await page.waitForFunction((previous) => {
      const separator = document.querySelector('.workspace-files-panel [role="separator"]')
      return Number(separator?.getAttribute('aria-valuemax')) > previous
    }, maximum)
    await dragToWidth(maximum + 64)
    expect(await panelWidth()).toBe(maximum + 64)
    await page.getByRole('button', { name: '展开侧边栏', exact: true }).click()
    await page.waitForFunction(
      (width) =>
        document.querySelector('.workspace-files-panel')?.getBoundingClientRect().width === width,
      maximum
    )

    const minimum = Number(await handle.getAttribute('aria-valuemin'))
    await dragToWidth(minimum - 24)
    expect(await panelWidth()).toBe(minimum)
    await dragToWidth(420)
    await files.getByRole('searchbox').waitFor({ state: 'hidden' })
    expect(await panelWidth()).toBe(420)
    expect(await preview.locator('code').textContent()).toBe(source)
    await handle.press('ArrowRight')
    expect(await panelWidth()).toBe(404)

    await setElectronContentSize(app, { width: 960, height: 720 })
    await page.waitForFunction(() => {
      const panel = document.querySelector('.workspace-files-panel')!
      return panel.getBoundingClientRect().width < 404
    })
    await setElectronContentSize(app, { width: 1440, height: 800 })
    await page.waitForFunction(
      () => document.querySelector('.workspace-files-panel')!.getBoundingClientRect().width === 404
    )
    await handle.dblclick()
    await files.getByRole('searchbox').waitFor()
    expect(await files.getByRole('tab', { selected: true }).getAttribute('title')).toBe(
      'src/hello.ts'
    )

    await dragToWidth(420)
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html[data-theme="dark"]').waitFor()
    await page.getByRole('button', { name: '语言', exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'English' }).click()
    await page.locator('#language-settings-menu').waitFor({ state: 'hidden' })
    await page.getByRole('separator', { name: 'Resize file sidebar' }).press('ArrowRight')
    await page.getByRole('tabpanel').locator('code').waitFor()
    await page.screenshot({ path: 'test-results/workspace-files-resize/narrow.png' })
  },
  electronScenarioTimeoutMs
)
