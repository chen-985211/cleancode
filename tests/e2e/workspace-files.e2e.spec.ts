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

it(
  'keeps an open file and its workspace listing in sync with external disk changes',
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
    await setElectronContentSize(resources.electronApp, { width: 1440, height: 800 })
    await page.getByRole('button', { name: '打开项目' }).click()
    const trigger = page.getByRole('button', { name: '文件', exact: true })
    await trigger.click()
    const files = page.getByRole('complementary', { name: '工作区文件' })
    expect(await files.getByRole('button', { name: '刷新文件' }).count()).toBe(0)
    await files.getByRole('searchbox').fill('hello')
    await files.getByRole('button', { name: 'src/hello.ts' }).click()
    const code = files.getByRole('tabpanel').locator('code')
    await code.locator('.hljs-keyword').first().waitFor()
    expect(await code.textContent()).toBe(source)
    const directory = join(workbench.projectDirectory, 'src')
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
