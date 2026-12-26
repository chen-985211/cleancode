// @vitest-environment node
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join, dirname, basename, posix } from 'node:path'
import {
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources
} from '../support/e2eWorkbench'
import { pollUntilState } from '../support/e2ePolling'

describe('application preferences in the desktop runtime', () => {
  let resources: E2eScenarioResources
  afterEach(async ({ task }) => {
    await teardownE2eScenario({
      resources,
      taskName: task.name,
      taskFailed: task.result?.state === 'fail',
      cleanupWorkbenchArtifacts: async ({ projectDirectory }) => {
        await rm(join(dirname(projectDirectory), 'worktrees', basename(projectDirectory)), {
          recursive: true,
          force: true
        })
      }
    })
  })
  it(
    'switches language, previews a terminal, applies project defaults and clears only the isolated cache',
    async () => {
      resources = {}
      const workbench = await createE2eWorkbench('cleancode-settings')
      resources.workbench = workbench
      const cwd = workbench.projectDirectory
      for (const args of [
        ['init', '--initial-branch=main'],
        [
          '-c',
          'user.name=Tester',
          '-c',
          'user.email=test@example.com',
          'commit',
          '--allow-empty',
          '-m',
          'initial'
        ]
      ])
        await promisify(execFile)('git', args, { cwd })
      await writeFile(join(cwd, 'local.ini'), 'local fixture')
      const app = await launchApp(workbench)
      resources.electronApp = app
      const page = await app.firstWindow()
      resources.page = page
      await page.waitForLoadState('domcontentloaded')
      await expectDesktopRuntime(page)
      page.setDefaultTimeout(10000)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const nav = page.getByRole('navigation', { name: '设置导航' })
      const pane = async (name: string) => {
        await nav.getByRole('button', { name, exact: true }).click()
        await page.getByRole('heading', { name, exact: true }).waitFor()
      }
      const capture = async (name: string) => {
        await page.locator('[data-application-settings-pane-direction="none"]').waitFor()
        await pollUntilState({
          description: 'settings overlay fully visible',
          timeoutMs: 5000,
          observe: () =>
            page
              .locator('#application-settings-dialog')
              .evaluate((el) => getComputedStyle(el).opacity),
          accept: (opacity) => opacity === '1'
        })
        await page.screenshot({ path: 'test-results/settings/' + name + '.png', scale: 'css' })
      }
      await button('添加项目').click()
      await button('新建分支工作区').waitFor()
      await button('设置').click()
      await page.getByRole('heading', { name: '通用', exact: true }).waitFor()
      expect(await nav.getByRole('button').count()).toBe(13)
      expect(await page.getByText('默认外部编辑器').count()).toBe(0)
      await capture('general')
      await button('语言').click()
      await page.getByRole('menuitemradio', { name: 'English' }).click()
      await page.getByRole('heading', { name: 'General', exact: true }).waitFor()
      await capture('english')
      await button('Language').click()
      await page.getByRole('menuitemradio', { name: '简体中文' }).click()
      await pane('外观')
      await button('主题').click()
      await page.getByRole('menuitemradio', { name: '深色' }).click()
      await page.locator('html[data-theme="dark"]').waitFor()
      await pane('通知')
      await capture('notifications')
      await pane('终端')
      await page.locator('.pref-xterm .xterm-screen').waitFor()
      const cursor = page.locator('.pref-xterm .xterm-cursor')
      await cursor.waitFor({ timeout: 3000 })
      expect(await cursor.evaluate((el) => getComputedStyle(el).animationName)).not.toBe('none')
      await page.getByRole('switch', { name: '光标闪烁' }).click()
      await pollUntilState({
        description: 'preview stops blinking after the setting changes',
        timeoutMs: 5000,
        observe: () => cursor.evaluate((el) => getComputedStyle(el).animationName),
        accept: (name) => name === 'none'
      })
      await capture('terminal')
      await pane('数据与存储')
      await page.getByText(workbench.appStateDirectory, { exact: true }).waitFor()
      await button('计算占用空间').click()
      await page.getByText(basename(cwd) + ' / main', { exact: true }).waitFor()
      await button('清理缓存').click()
      await button('确认清理').click()
      await button('清理缓存').waitFor()
      await capture('storage')
      await pane('工作区')
      await page.getByLabel('新分支名称前缀').fill('feat/')
      await page.getByLabel('将这些文件复制到新工作区').fill('local.ini')
      await pollUntilState({
        description: 'saved project defaults for the branch form',
        timeoutMs: 10000,
        observe: () =>
          page.evaluate(
            async (projectDirectory) =>
              (await window.cleancode!.getWorkspaceDefaults({ projectDirectory })).defaults
                .creation,
            cwd
          ),
        accept: (value) => value?.files[0] === 'local.ini' && value.prefix === 'feat/'
      })
      const preview = page.getByLabel('预览新工作区')
      expect(await preview.textContent()).toContain(posix.join(basename(cwd), 'feat/'))
      await preview.scrollIntoViewIfNeeded()
      await capture('workspace')
      await button('返回工作区').click()
      await button('新建分支工作区').click()
      const input = page.getByLabel('分支名称', { exact: true })
      await pollUntilState({
        description: 'prefilled branch name',
        timeoutMs: 10000,
        observe: () => input.inputValue(),
        accept: (value) => value === 'feat/'
      })
      await input.fill('feat/test')
      await button('创建 Worktree').click()
      await page.getByRole('dialog', { name: '新建分支工作区' }).waitFor({ state: 'hidden' })
      expect(
        await readFile(
          join(dirname(cwd), 'worktrees', basename(cwd), 'feat', 'test', 'local.ini'),
          'utf8'
        )
      ).toBe('local fixture')
    },
    electronScenarioTimeoutMs
  )
})
