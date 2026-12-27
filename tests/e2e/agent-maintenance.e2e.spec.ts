// @vitest-environment node
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'
import {
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources
} from '../support/e2eWorkbench'

describe('Agent maintenance in the desktop runtime', () => {
  let resources: E2eScenarioResources
  afterEach(async ({ task }) => {
    await teardownE2eScenario({
      resources,
      taskName: task.name,
      taskFailed: task.result?.state === 'fail'
    })
  })
  it(
    'installs through the isolated manager and makes the CLI selectable without a manual refresh',
    async () => {
      resources = {}
      const workbench = await createE2eWorkbench('cleancode-packages')
      resources.workbench = workbench
      const home = workbench.appStateDirectory
      const bin = join(home, 'fake-bin')
      await mkdir(bin)
      const environment = await createManagerEnvironment(home, bin)
      // Let Windows bootstrap Electron with its real system paths and user profile.
      // Apply the isolated CLI search path in the main process before app code runs.
      const app = await launchApp(
        workbench,
        process.platform === 'win32' ? { mainProcessEnvironment: environment } : { environment }
      )
      resources.electronApp = app
      const page = await app.firstWindow()
      resources.page = page
      // Report the blocked UI step and capture diagnostics before the scenario deadline.
      page.setDefaultTimeout(15_000)
      expect(await app.evaluate(() => process.env.PATH)).toBe(environment.PATH)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      await button('添加项目').click()
      await button('设置').click()
      await page
        .getByRole('navigation', { name: '设置导航' })
        .getByRole('button', { name: 'Agent', exact: true })
        .click()
      const install = button('安装 GitHub Copilot')
      await install.waitFor()
      await install.click()
      const configure = button('配置 GitHub Copilot')
      await configure.waitFor()
      const rows = page.locator('.agent-settings-row')
      expect(
        await rows.evaluateAll((elements) =>
          elements.every((row) => {
            const style = getComputedStyle(row)
            return style.borderTopWidth === '0px' && style.borderBottomWidth === '0px'
          })
        )
      ).toBe(true)
      const height = await configure.evaluate((el) => el.closest('article')!.offsetHeight)
      await configure.click()
      await page.getByRole('menuitem', { name: '启动配置…' }).click()
      const dialog = page.getByRole('dialog', { name: 'GitHub Copilot 启动配置' })
      const command = dialog.getByRole('textbox', { name: '命令' })
      await command.fill('discard-me')
      await command.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      expect(await configure.evaluate((el) => el === document.activeElement)).toBe(true)
      expect(await configure.evaluate((el) => el.closest('article')!.offsetHeight)).toBe(height)
      await button('默认 Agent').click()
      const copilot = page.getByRole('menuitemradio', { name: 'GitHub Copilot', exact: true })
      await copilot.click()
      expect((await readFile(join(bin, 'calls'), 'utf8')).trim().split('\n')).toEqual([
        expect.stringContaining('@github/copilot@latest')
      ])
      await button('返回工作区').click()
      await button('选择默认 Agent').click()
      await copilot.waitFor()
      expect(await copilot.getAttribute('aria-checked')).toBe('true')
    },
    electronScenarioTimeoutMs
  )
})

async function createManagerEnvironment(
  home: string,
  bin: string
): Promise<Record<string, string>> {
  if (process.platform === 'win32') {
    // npm installs both launchers. The POSIX one must never win on Windows.
    await writeFile(join(bin, 'npm'), '#!/bin/sh\nexit 1')
    await writeFile(
      join(bin, 'npm.cmd'),
      [
        '@echo off',
        '>>"%~dp0calls" echo %*',
        '>"%~dp0copilot.cmd" echo @exit /b 0',
        'exit /b 0',
        ''
      ].join('\r\n')
    )
    const system = join(process.env.SystemRoot!, 'System32')
    // Registering the project calls Git. Do not inherit other CLI or npm locations.
    const gitBin = (process.env.PATH ?? '')
      .split(delimiter)
      .map((dir) => dir.trim().replace(/^"|"$/g, ''))
      .find((dir) => isAbsolute(dir) && existsSync(join(dir, 'git.exe')))
    if (!gitBin) throw new Error('Git is required for the test workspace')
    return {
      PATH: [bin, system, join(system, 'WindowsPowerShell', 'v1.0'), gitBin].join(delimiter),
      HOME: home
    }
  }
  const shell = join(bin, 'shell')
  // Do not read the user's login PATH. The fixture manager writes only inside fake-bin.
  await writeFile(shell, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  await writeFile(
    join(bin, 'npm'),
    [
      '#!/bin/sh',
      'set -eu',
      'cd "$(dirname "$0")"',
      'printf "%s\\n" "$*" >> calls',
      'printf "#!/bin/sh\\nexit 0\\n" > copilot',
      'chmod +x copilot'
    ].join('\n'),
    { mode: 0o755 }
  )
  return {
    PATH: [bin, '/usr/bin', '/bin'].join(delimiter),
    HOME: home,
    SHELL: shell
  }
}
