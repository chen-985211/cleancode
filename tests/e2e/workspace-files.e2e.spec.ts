// @vitest-environment node
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources
} from '../support/e2eWorkbench'

it(
  'opens a file from the current physical workspace in the workbench sidebar',
  async ({ onTestFinished }) => {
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
    const source = 'export const greeting = "来自工作区"\n'
    await mkdir(join(workbench.projectDirectory, 'src'))
    await writeFile(join(workbench.projectDirectory, 'src', 'hello.ts'), source)
    resources.electronApp = await launchApp(workbench)
    const page = await resources.electronApp.firstWindow()
    resources.page = page
    await expectDesktopRuntime(page)
    await page.getByRole('button', { name: '打开项目' }).click()
    const trigger = page.getByRole('button', { name: '文件', exact: true })
    await trigger.click()
    const files = page.getByRole('complementary', { name: '工作区文件' })
    await files.getByRole('searchbox').fill('hello')
    await files.getByRole('button', { name: 'src/hello.ts' }).click()
    const code = files.getByRole('tabpanel').locator('code')
    await code.locator('.hljs-keyword').first().waitFor()
    expect(await code.textContent()).toBe(source)
    await files.getByRole('button', { name: '收起文件侧栏' }).click()
    await files.waitFor({ state: 'detached' })
    expect(await trigger.evaluate((button) => button === document.activeElement)).toBe(true)
  },
  electronScenarioTimeoutMs
)
