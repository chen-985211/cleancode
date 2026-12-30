// @vitest-environment node

import type { ElectronApplication } from 'playwright'
import { setElectronWindowSize, waitForElectronWindowSize } from '../support/e2eWindow'

import {
  closeElectronApp,
  createE2eWorkbench,
  electronLaunchTimeoutMs,
  electronScenarioTimeoutMs,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources,
  type E2eWorkbench
} from '../support/e2eWorkbench'

describe('window state persistence e2e', () => {
  let electronApp: ElectronApplication
  let resources: E2eScenarioResources
  let workbench: E2eWorkbench

  beforeEach(async () => {
    resources = {}
    workbench = await createE2eWorkbench('cleancode-window-state-e2e')
    resources.workbench = workbench
    electronApp = await launchApp(workbench)
    resources.electronApp = electronApp
    resources.page = await electronApp.firstWindow()
  }, electronLaunchTimeoutMs)

  afterEach(async ({ task }) => {
    await teardownE2eScenario({
      resources,
      taskFailed: task.result?.state === 'fail',
      taskName: task.name
    })
  })

  it(
    'restores the previous normal window size in a new application process',
    async () => {
      const expectedSize = { width: 1_000, height: 700 }
      await setElectronWindowSize(electronApp, expectedSize)

      await closeElectronApp(electronApp)
      resources.electronApp = undefined
      resources.page = undefined

      electronApp = await launchApp(workbench)
      resources.electronApp = electronApp
      resources.page = await electronApp.firstWindow()

      expect(await waitForElectronWindowSize(electronApp, expectedSize)).toEqual([
        expectedSize.width,
        expectedSize.height
      ])
    },
    electronScenarioTimeoutMs
  )
})
