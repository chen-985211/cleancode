// @vitest-environment node

import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright'

import {
  closeElectronApp,
  createE2eWorkbench,
  electronLaunchTimeoutMs,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  waitForProcessIdExit,
  waitForTextFile,
  type E2eScenarioResources,
  type E2eWorkbench
} from '../support/e2eWorkbench'
import { pollUntilState } from '../support/e2ePolling'

interface NativeQuitDialogObservation {
  readonly options: {
    readonly buttons?: readonly string[]
    readonly cancelId?: number
    readonly defaultId?: number
    readonly detail?: string
    readonly message?: string
    readonly noLink?: boolean
    readonly type?: string
  }
  readonly parentWindowId: number | null
}

describe('application quit confirmation e2e', () => {
  let workbench: E2eWorkbench
  let electronApp: ElectronApplication
  let page: Page
  let resources: E2eScenarioResources

  beforeEach(async () => {
    resources = {}
    workbench = await createE2eWorkbench('cleancode-application-quit-confirmation-e2e')
    resources.workbench = workbench
    electronApp = await launchApp(workbench)
    resources.electronApp = electronApp
    page = await electronApp.firstWindow()
    resources.page = page
    await page.waitForLoadState('domcontentloaded')
  }, electronLaunchTimeoutMs)

  afterEach(async ({ task }) => {
    await teardownE2eScenario({
      resources,
      taskFailed: task.result?.state === 'fail',
      taskName: task.name
    })
  })

  it(
    'releases an in-flight CLI version probe when the application exits',
    async () => {
      const windows = process.platform === 'win32'
      const executable = join(workbench.registryDirectory, windows ? 'probe.ps1' : 'probe.sh')
      const marker = join(workbench.registryDirectory, 'probe.pid')
      await writeFile(
        executable,
        windows
          ? '[IO.File]::WriteAllText($env:CLEANCODE_PROBE_PID, [string]$PID)\nStart-Sleep -Seconds 45'
          : '#!/bin/sh\nprintf "%s" "$$" > "$CLEANCODE_PROBE_PID"\nexec /bin/sleep 45\n',
        { mode: 0o700 }
      )
      await page.evaluate(
        async ({ executable, marker }) => {
          await window.cleancode!.updateAgentProviderPreferences({
            providerOverrides: {
              codex: { executable, argumentsText: '', environment: { CLEANCODE_PROBE_PID: marker } }
            }
          })
          void window.cleancode!.inspectAgentProvider({ providerId: 'codex' })
        },
        { executable, marker }
      )
      const pid = Number(
        await waitForTextFile(marker, {
          isComplete: (text) => /^[1-9]\d*$/.test(text),
          timeoutMs: 10_000
        })
      )
      try {
        await closeElectronApp(electronApp)
        resources.electronApp = undefined
        resources.page = undefined
        await waitForProcessIdExit(pid)
      } catch (error) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch (killError) {
          if ((killError as NodeJS.ErrnoException).code !== 'ESRCH') throw killError
        }
        throw error
      }
    },
    electronScenarioTimeoutMs
  )

  it(
    'keeps the app usable after canceling the native quit dialog and exits on confirmation',
    { tags: 'smoke', timeout: electronScenarioTimeoutMs },
    async () => {
      await expectDesktopRuntime(page)
      await installNativeQuitDialogProbe(electronApp, 0)

      await pressApplicationQuitShortcut(electronApp)

      const observation = await waitForNativeQuitDialogObservation(electronApp)
      expect(observation.options).toEqual({
        buttons: ['取消', '退出'],
        cancelId: 0,
        defaultId: 0,
        message: '退出 cleancode？',
        noLink: true,
        type: 'none'
      })
      expect(observation.parentWindowId).not.toBeNull()
      expect(await page.getByRole('alertdialog').count()).toBe(0)
      expect(electronApp.process().exitCode).toBeNull()

      await page.getByRole('button', { name: '设置', exact: true }).click()
      await page.locator('.application-settings-surface').waitFor()

      await installNativeQuitDialogProbe(electronApp, 1)
      const [exit] = await Promise.all([
        once(electronApp.process(), 'exit'),
        pressApplicationQuitShortcut(electronApp)
      ])
      resources.electronApp = undefined
      resources.page = undefined
      expect(exit).toEqual([0, null])
    }
  )
})

async function installNativeQuitDialogProbe(
  electronApp: ElectronApplication,
  response: 0 | 1
): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow, dialog }, response) => {
    const runtime = globalThis as typeof globalThis & {
      __cleancodeNativeQuitDialogObservation?: NativeQuitDialogObservation
    }

    Object.defineProperty(dialog, 'showMessageBox', {
      configurable: true,
      value: async (...args: unknown[]) => {
        const options = args.at(-1) as NativeQuitDialogObservation['options']
        const parentWindow = args.length === 2 ? (args[0] as { readonly id?: number }) : undefined
        runtime.__cleancodeNativeQuitDialogObservation = {
          options,
          parentWindowId: parentWindow?.id ?? null
        }
        return { checkboxChecked: false, response }
      }
    })

    if (!BrowserWindow.getAllWindows()[0]) throw new Error('Expected the main application window.')
  }, response)
}

async function waitForNativeQuitDialogObservation(
  electronApp: ElectronApplication
): Promise<NativeQuitDialogObservation> {
  const observation = await pollUntilState({
    accept: (observation) => observation !== null,
    description: 'native application quit confirmation',
    observe: () =>
      electronApp.evaluate(() => {
        const runtime = globalThis as typeof globalThis & {
          __cleancodeNativeQuitDialogObservation?: NativeQuitDialogObservation
        }
        return runtime.__cleancodeNativeQuitDialogObservation ?? null
      }),
    timeoutMs: 5_000
  })
  if (!observation) throw new Error('Expected the native application quit confirmation.')
  return observation
}

async function pressApplicationQuitShortcut(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow }, platform) => {
    const target = BrowserWindow.getAllWindows()[0]
    if (!target) throw new Error('Expected the main application window.')

    for (const type of ['keyDown', 'keyUp'] as const) {
      target.webContents.sendInputEvent({
        keyCode: 'Q',
        modifiers: [platform === 'darwin' ? 'meta' : 'control'],
        type
      })
    }
  }, process.platform)
}
