// @vitest-environment node

import { execFile } from 'node:child_process'
import { access, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'

import type { ElectronApplication, Locator, Page } from 'playwright'

import { uxEnvironment, writeTimingReport } from '../support/uxMeasurements'
import { selectProjectStyle } from '../support/e2eProjectSidebar'
import {
  terminalWorkspaceRetentionEarlyMarker,
  terminalWorkspaceRetentionFixtureFileName,
  terminalWorkspaceRetentionInvisiblePadding,
  terminalWorkspaceRetentionLateMarker,
  terminalQueryFixtureFileName,
  writeTerminalQueryFixtureScript,
  writeTerminalWorkspaceRetentionFixtureScript
} from '../fixtures/contexts/run/fakeTerminalPrograms'
import {
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  readOnlyJsonFile,
  selectBlankCanvasAction,
  teardownE2eScenario,
  waitForTextFile,
  type E2eScenarioResources,
  type E2eWorkbench
} from '../support/e2eWorkbench'
import { pollUntilState } from '../support/e2ePolling'
import {
  asE2eTerminalInput,
  createE2eFileCommand,
  createE2eNodeScriptCommand,
  createE2eTerminalEnvironment,
  expectTerminalWorkingDirectory,
  readTerminalSessionId,
  waitForTerminalOutput,
  waitForTerminalShellReady,
  writeTerminalCommand
} from '../support/e2eTerminal'
import { ensureTerminalDomRenderer } from '../support/terminalSelectionE2e'
import {
  armTerminalWorkspaceMeasurement,
  readTerminalWorkspaceMeasurement
} from '../support/terminalWorkspacePresentationE2e'

const execFileAsync = promisify(execFile)
const gitLocalEnvironmentVariables = [
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_CONFIG',
  'GIT_CONFIG_PARAMETERS',
  'GIT_CONFIG_COUNT',
  'GIT_OBJECT_DIRECTORY',
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_GRAFT_FILE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_REPLACE_REF_BASE',
  'GIT_PREFIX',
  'GIT_SHALLOW_FILE',
  'GIT_COMMON_DIR'
] as const

describe('git branch workspaces e2e', () => {
  let workbench: E2eWorkbench
  let electronApp: ElectronApplication
  let page: Page
  let resources: E2eScenarioResources

  beforeEach(async () => {
    resources = {}
    workbench = await createE2eWorkbench('cleancode-git-e2e')
    resources.workbench = workbench
    await initializeGitProject(workbench.projectDirectory)
    electronApp = await launchApp(workbench, {
      environment: createE2eTerminalEnvironment()
    })
    resources.electronApp = electronApp
    page = await electronApp.firstWindow()
    resources.page = page
    await page.waitForLoadState('domcontentloaded')
    await selectProjectStyle(page, '树状')
  }, electronScenarioTimeoutMs)

  afterEach(async ({ task }) => {
    await teardownE2eScenario({
      cleanupWorkbenchArtifacts: async (currentWorkbench) => {
        await rm(projectWorktreesDirectory(currentWorkbench.projectDirectory), {
          recursive: true,
          force: true
        })
      },
      resources,
      taskFailed: task.result?.state === 'fail',
      taskName: task.name
    })
  }, electronScenarioTimeoutMs)

  it(
    'keeps a switched-away worktree and names its pending file when archive is requested',
    async () => {
      const branch = 'draft-test'
      await page.getByRole('button', { name: '添加项目' }).click()
      const project = page.getByRole('group', {
        name: `项目 ${basename(workbench.projectDirectory)}`
      })
      await project.getByRole('button', { name: '新建分支工作区' }).click()
      await project.getByLabel('分支名称').fill(branch)
      await project.getByRole('button', { name: '创建 Worktree' }).click()
      const linked = project.getByRole('button', { name: /draft-test.*独立工作区/ })
      await waitForCurrentWorkspace(linked)
      await page.getByRole('button', { name: '文件', exact: true }).click()
      await page.getByRole('button', { name: 'README.md', exact: true }).click()
      await page.getByRole('button', { name: '源码', exact: true }).click()
      const editor = page.getByRole('textbox', { name: '编辑 README.md' })
      await editor.fill('my unsaved text')
      const main = project.locator('.default-branch-selector__select')
      await main.click()
      await waitForCurrentWorkspace(main)
      const files = page.getByRole('complementary', { name: '工作区文件' })
      expect(await files.getByRole('tab').count()).toBe(0)
      await files.getByRole('button', { name: 'README.md', exact: true }).click()
      await files.getByRole('tabpanel').getByText('hello', { exact: true }).waitFor()
      await linked.hover()
      await project.getByRole('button', { name: '打开 draft-test 工作区菜单' }).click()
      await page.getByRole('menuitem', { name: '归档工作区' }).click()
      await page
        .getByRole('dialog', { name: '归档工作区 draft-test' })
        .getByRole('button', { name: '归档工作区' })
        .click()
      const warning = page.getByRole('alert').filter({ hasText: 'README.md' })
      await warning.waitFor()
      await warning.getByRole('button', { name: /关闭/ }).click()
      await access(join(branchWorktreeDirectory(workbench.projectDirectory, branch), '.git'))
      await linked.click()
      await waitForCurrentWorkspace(linked)
      await files.getByRole('tab', { name: 'README.md', selected: true }).waitFor()
      expect(await editor.inputValue()).toBe('my unsaved text')
      await editor.fill('save the draft on return')
      await main.click()
      await waitForCurrentWorkspace(main)
      await files.getByRole('button', { name: '收起文件侧栏' }).click()
      await linked.click()
      await waitForCurrentWorkspace(linked)
      expect(await files.count()).toBe(0)
      page.on('dialog', (dialog) => expect(dialog.type()).toBe('beforeunload'))
      const reloaded = page.waitForEvent('load')
      await electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.webContents.reload()
      )
      await reloaded
      const worktreeDirectory = branchWorktreeDirectory(workbench.projectDirectory, branch)
      expect(await readFile(join(worktreeDirectory, 'README.md'), 'utf8')).toBe(
        'save the draft on return'
      )
      expect(await readFile(join(workbench.projectDirectory, 'README.md'), 'utf8')).toBe('hello\n')
    },
    electronScenarioTimeoutMs
  )

  it(
    'creates a real worktree from the branch at the bottom of a TODO card',
    async () => {
      const branch = 'fix/todo-timeout'
      await page.getByRole('button', { name: '添加项目' }).click()
      await page.getByRole('button', { name: '打开待办清单' }).click()
      await page.getByRole('button', { name: '记一条' }).click()
      const title = page.getByRole('textbox', { name: '待办内容' })
      await title.fill('修复超时')
      await page.getByRole('textbox', { name: '备注' }).fill('检查会话')
      const field = page.getByRole('textbox', { name: '工作区分支名' })
      await field.fill(branch)
      await title.press('Enter')
      await page.getByRole('textbox', { name: '待办内容' }).press('Escape')
      await page.getByRole('button', { name: '修复超时', exact: true }).click()
      await field.press('Escape')
      const row = page.locator('.todo-expanded')
      const note = (await row.locator('.todo-note').boundingBox())!
      const branchValue = row.getByRole('button', { name: branch, exact: true })
      expect((await branchValue.boundingBox())!.y).toBeGreaterThanOrEqual(note.y + note.height)
      await branchValue.click()
      expect(await field.evaluate((el) => el === document.activeElement)).toBe(true)
      await field.press('Escape')
      await row.screenshot({ path: 'test-results/todo-drawer/branch-workspace.png' })
      const trigger = row.getByRole('button', { name: '创建工作区' })
      await trigger.click()
      const form = page.getByRole('dialog', { name: '新建分支工作区' })
      expect(await form.getByLabel('分支名称').inputValue()).toBe(branch)
      const create = form.getByRole('button', { name: '创建 Worktree', exact: true })
      expect(await create.count()).toBe(1)
      const drawer = (await page.locator('#project-todo-drawer').boundingBox())!
      expect((await form.boundingBox())!.x).toBeGreaterThanOrEqual(drawer.x)
      await form.getByRole('button', { name: '基准分支' }).click()
      await page.getByRole('menuitemradio', { name: 'main', exact: true }).click()
      await trigger.click()
      await trigger.and(page.locator(':focus')).waitFor()
      await trigger.click()
      await form.getByLabel('分支名称').press('Escape')
      await trigger.and(page.locator(':focus')).waitFor()
      await trigger.click()
      expect(await form.getByLabel('分支名称').inputValue()).toBe(branch)
      expect((await execGit(workbench.projectDirectory, ['branch', '--list', branch])).stdout).toBe(
        ''
      )
      await create.click()
      await waitForCurrentWorkspace(
        page.getByRole('button', { name: /fix\/todo-timeout.*独立工作区/ })
      )
      await expectCurrentGitBranch(
        branchWorktreeDirectory(workbench.projectDirectory, branch),
        branch
      )
    },
    electronScenarioTimeoutMs
  )

  it(
    'creates from the chosen local base after a remote refresh fails',
    { timeout: electronScenarioTimeoutMs },
    async () => {
      const project = workbench.projectDirectory
      const remote = join(workbench.registryDirectory, 'upstream.git')
      await execGit(project, ['branch', 'feature/login'])
      const baseCommit = (await execGit(project, ['rev-parse', 'feature/login'])).stdout.trim()
      await execGit(project, ['commit', '--allow-empty', '-m', 'Advance main'])
      await execGit(project, ['clone', '--bare', project, remote])
      await execGit(project, ['remote', 'add', 'origin', remote])
      await execGit(project, ['fetch', 'origin'])
      await execGit(project, ['remote', 'set-head', 'origin', 'main'])
      await execGit(project, ['branch', '3'])
      await execGit(project, ['switch', 'feature/login'])
      await page.getByRole('button', { name: '添加项目' }).click()
      await page.getByRole('button', { name: '新建分支工作区' }).click()
      const form = page.getByRole('dialog', { name: '新建分支工作区' })
      const name = form.getByLabel('分支名称')
      expect(await name.inputValue()).toBe('')
      await name.fill('test/login-api')
      const base = form.getByRole('button', { name: '基准分支' })
      await base.click()
      const menu = page.getByRole('menu', { name: '基准分支' })
      expect(await menu.getByRole('menuitemradio').allTextContents()).toEqual([
        'origin/main',
        'feature/login'
      ])
      expect(
        await menu
          .getByRole('menuitemradio', { name: 'origin/main', exact: true })
          .getAttribute('aria-checked')
      ).toBe('true')
      await mkdir('test-results/worktree-base', { recursive: true })
      await page.locator('.branch-workspace-base-menu[data-surface-motion-state="open"]').waitFor()
      await page.screenshot({
        path: 'test-results/worktree-base/menu.png',
        clip: { x: 0, y: 80, width: 320, height: 455 }
      })
      await page.keyboard.press('Escape')
      await menu.waitFor({ state: 'hidden' })
      expect(await base.evaluate((button) => button === document.activeElement)).toBe(true)
      await execGit(project, [
        'remote',
        'set-url',
        'origin',
        join(workbench.registryDirectory, 'unavailable')
      ])
      const create = form.getByRole('button', { name: '创建 Worktree' })
      await create.click()
      await page.getByText('无法使用该基准分支。请重试或选择其他分支。').waitFor()
      expect(await name.inputValue()).toBe('test/login-api')
      await base.click()
      await menu.getByRole('menuitemradio', { name: 'feature/login', exact: true }).click()
      expect(await base.textContent()).toBe('feature/login')
      await create.click()
      await waitForCurrentWorkspace(
        page.getByRole('button', { name: /test\/login-api.*独立工作区/ })
      )
      expect(
        (
          await execGit(branchWorktreeDirectory(project, 'test/login-api'), ['rev-parse', 'HEAD'])
        ).stdout.trim()
      ).toBe(baseCommit)
      await expectCurrentGitBranch(project, 'feature/login')
    }
  )

  it(
    'creates a git worktree branch workspace and switches terminal working directories',
    { tags: 'smoke', timeout: electronScenarioTimeoutMs },
    async () => {
      await expectDesktopRuntime(page)
      await page.getByRole('button', { name: '添加项目' }).click()

      const projectCard = page.getByRole('group', {
        name: `项目 ${basename(workbench.projectDirectory)}`
      })
      const featureWorktreeDirectory = branchWorktreeDirectory(
        workbench.projectDirectory,
        'feature/sidebar'
      )

      await projectCard.getByRole('button', { name: '新建分支工作区' }).click()
      await projectCard.getByLabel('分支名称').fill('feature/sidebar')
      await projectCard.getByRole('button', { name: '创建 Worktree' }).click()
      const featureWorkspace = projectCard.getByRole('button', {
        name: /feature\/sidebar.*独立工作区/
      })
      await featureWorkspace.waitFor()
      await waitForCurrentWorkspace(featureWorkspace)
      await access(join(featureWorktreeDirectory, '.git'))
      const canonicalFeatureWorktreeDirectory = await realpath(featureWorktreeDirectory)
      await expectCurrentGitBranch(featureWorktreeDirectory, 'feature/sidebar')

      await selectBlankCanvasAction(page, '新建终端')
      await waitForTerminalShellReady(page, 'Terminal 1')
      const featureSessionId = await readTerminalSessionId(page, 'Terminal 1')
      await expectTerminalWorkingDirectory(page, 'Terminal 1', featureWorktreeDirectory)

      const mainWorkspace = projectCard.locator('.default-branch-selector__select')
      await mainWorkspace.click()
      await waitForCurrentWorkspace(mainWorkspace)
      await waitForTerminalSessionDetached(page, featureSessionId)
      await selectBlankCanvasAction(page, '新建终端')
      await waitForTerminalShellReady(page, 'Terminal 1')
      expect(await readTerminalSessionId(page, 'Terminal 1')).not.toBe(featureSessionId)
      await expectTerminalWorkingDirectory(page, 'Terminal 1', workbench.projectDirectory)

      const projectMetadata = JSON.parse(
        await readOnlyJsonFile(workbench.appStateDirectory, 'project.json')
      ) as {
        workspaces: Array<{
          workspaceId: string
          workspaceKind: 'default' | 'linked-worktree'
          displayName: string
          directory: string
          gitBranch: string | null
          isCurrent: boolean
        }>
      }

      expect(projectMetadata.workspaces).toEqual([
        {
          workspaceId: expect.any(String),
          workspaceKind: 'default',
          displayName: 'main',
          directory: workbench.projectDirectory,
          gitBranch: 'main',
          isCurrent: true
        },
        {
          workspaceId: expect.any(String),
          workspaceKind: 'linked-worktree',
          displayName: 'feature/sidebar',
          directory: canonicalFeatureWorktreeDirectory,
          gitBranch: 'feature/sidebar',
          isCurrent: false
        }
      ])
    }
  )

  it(
    'keeps bounded terminal scrollback and background output across worktree switches',
    async () => {
      await expectDesktopRuntime(page)
      await page.getByRole('button', { name: '添加项目' }).click()

      const projectCard = page.getByRole('group', {
        name: `项目 ${basename(workbench.projectDirectory)}`
      })
      const branchName = 'feature/terminal-retention'
      const featureWorktreeDirectory = branchWorktreeDirectory(
        workbench.projectDirectory,
        branchName
      )

      await projectCard.getByRole('button', { name: '新建分支工作区' }).click()
      await projectCard.getByLabel('分支名称').fill(branchName)
      await projectCard.getByRole('button', { name: '创建 Worktree' }).click()
      const featureWorkspace = projectCard.getByRole('button', {
        name: /feature\/terminal-retention.*独立工作区/
      })
      await featureWorkspace.waitFor()
      await waitForCurrentWorkspace(featureWorkspace)
      await selectBlankCanvasAction(page, '新建终端')
      await waitForTerminalShellReady(page, 'Terminal 1')

      await writeTerminalCommand(
        page,
        'Terminal 1',
        asE2eTerminalInput(
          createE2eNodeScriptCommand(
            join(featureWorktreeDirectory, terminalWorkspaceRetentionFixtureFileName)
          )
        )
      )
      await waitForTerminalOutput(page, 'Terminal 1', terminalWorkspaceRetentionLateMarker)
      const sessionId = await readTerminalSessionId(page, 'Terminal 1')
      await waitForVisibleXtermText(page, sessionId, terminalWorkspaceRetentionLateMarker)
      const visibleQueryReport = join(featureWorktreeDirectory, 'visible-query-report.json')
      await writeTerminalCommand(
        page,
        'Terminal 1',
        asE2eTerminalInput(
          createE2eNodeScriptCommand(join(featureWorktreeDirectory, terminalQueryFixtureFileName), [
            visibleQueryReport
          ])
        )
      )
      const visibleQuery = JSON.parse(await waitForTextFile(visibleQueryReport)) as {
        readonly count: number
        readonly backgroundCount: number
        readonly backgroundResponses: readonly string[]
      }
      const expectedBackgroundCount = process.platform === 'win32' ? 0 : 1
      expect(visibleQuery).toMatchObject({
        count: 1,
        backgroundCount: expectedBackgroundCount
      })

      const boundedOutputTail = await readTerminalOutputTail(page, sessionId)
      expect(terminalWorkspaceRetentionInvisiblePadding.length).toBeGreaterThan(8192)
      expect(boundedOutputTail.length).toBeLessThanOrEqual(8192)
      expect(boundedOutputTail).toContain(terminalWorkspaceRetentionLateMarker)

      const mainWorkspace = projectCard.locator('.default-branch-selector__select')
      await mainWorkspace.click()
      await waitForCurrentWorkspace(mainWorkspace)
      await waitForTerminalSessionDetached(page, sessionId)

      const hiddenOutputMarker = '__TERMINAL_HIDDEN_WORKSPACE_OUTPUT__'
      const hiddenOutputReport = join(featureWorktreeDirectory, 'hidden-output-report.txt')
      const hiddenOutputInput = asE2eTerminalInput(
        createE2eFileCommand({
          files: { [hiddenOutputReport]: 'done' },
          output: hiddenOutputMarker
        })
      )
      await page.evaluate(
        ({ hiddenOutputInput, sessionId }) =>
          window.cleancode?.writeTerminal({
            sessionId,
            input: hiddenOutputInput
          }),
        { hiddenOutputInput, sessionId }
      )
      expect(await waitForTextFile(hiddenOutputReport)).toBe('done')
      const hiddenQueryReport = join(featureWorktreeDirectory, 'hidden-query-report.json')
      const hiddenQueryInput = asE2eTerminalInput(
        createE2eNodeScriptCommand(join(featureWorktreeDirectory, terminalQueryFixtureFileName), [
          hiddenQueryReport
        ])
      )
      await page.evaluate(
        ({ hiddenQueryInput, sessionId }) =>
          window.cleancode?.writeTerminal({
            sessionId,
            input: hiddenQueryInput
          }),
        { hiddenQueryInput, sessionId }
      )
      const hiddenQuery = JSON.parse(await waitForTextFile(hiddenQueryReport)) as {
        readonly count: number
        readonly backgroundCount: number
        readonly backgroundResponses: readonly string[]
      }
      expect(hiddenQuery).toMatchObject({
        count: 1,
        backgroundCount: expectedBackgroundCount
      })
      expect(hiddenQuery.backgroundResponses).toEqual(visibleQuery.backgroundResponses)

      await armTerminalWorkspaceMeasurement(featureWorkspace, [{ kind: 'terminal', sessionId }])
      await featureWorkspace.click()
      await waitForCurrentWorkspace(featureWorkspace)
      await waitForRestoredTerminalSurface(page, sessionId)
      expect(await readTerminalSessionId(page, 'Terminal 1')).toBe(sessionId)
      await waitForVisibleXtermText(page, sessionId, hiddenOutputMarker)
      const measurement = await readTerminalWorkspaceMeasurement(page)
      expect(measurement.blankFrames).toBe(0)
      expect(measurement.sampledFrames).toBe(20)
      expect(measurement.latencyMs).toBeGreaterThanOrEqual(0)
      await scrollTerminalToTop(page, sessionId)
      await waitForVisibleXtermText(page, sessionId, terminalWorkspaceRetentionEarlyMarker)

      // Drop the renderer while the user is reading history. The PTY, model and
      // workspace selection all remain real, only the pressure signal is injected.
      await mainWorkspace.click()
      await waitForCurrentWorkspace(mainWorkspace)
      await waitForTerminalSessionDetached(page, sessionId)
      await electronApp.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]!.webContents.send('cleancode:memory-pressure', {
          level: 'critical',
          memoryGiB: 16
        })
      })
      await page.locator('body > [inert] .xterm').first().waitFor({ state: 'detached' })
      await armTerminalWorkspaceMeasurement(featureWorkspace, [{ kind: 'terminal', sessionId }])
      await featureWorkspace.click()
      await waitForCurrentWorkspace(featureWorkspace)
      const recovered = await readTerminalWorkspaceMeasurement(page)
      expect(recovered.blankFrames, JSON.stringify(recovered.blankReasons)).toBe(0)
      expect(recovered.sampledFrames).toBe(20)
      expect(await readTerminalSessionId(page, 'Terminal 1')).toBe(sessionId)
      await waitForVisibleXtermText(page, sessionId, terminalWorkspaceRetentionEarlyMarker)
      await writeTimingReport(
        'terminal-surface-presentation/workspace-switch-timing.json',
        await uxEnvironment(electronApp),
        {
          feedbackMs: [measurement.feedbackMs],
          readyMs: [measurement.latencyMs],
          recoveryFeedbackMs: [recovered.feedbackMs],
          recoveryMs: [recovered.latencyMs]
        },
        { ...measurement, recovered }
      )
    },
    electronScenarioTimeoutMs
  )
})

async function initializeGitProject(directory: string): Promise<void> {
  await execGit(directory, ['init', '--initial-branch=main'])
  await execGit(directory, ['config', 'user.email', 'test@example.com'])
  await execGit(directory, ['config', 'user.name', 'Test User'])
  await writeFile(join(directory, 'README.md'), 'hello\n')
  await writeTerminalWorkspaceRetentionFixtureScript(directory)
  await writeTerminalQueryFixtureScript(directory)
  await execGit(directory, [
    'add',
    'README.md',
    terminalWorkspaceRetentionFixtureFileName,
    terminalQueryFixtureFileName
  ])
  await execGit(directory, ['commit', '-m', 'initial'])
}

async function readTerminalOutputTail(page: Page, sessionId: string): Promise<string> {
  return page.evaluate(
    (targetSessionId) =>
      document.querySelector<HTMLElement>(
        `[data-terminal-output-tail][data-terminal-session-id="${targetSessionId}"]`
      )?.textContent ?? '',
    sessionId
  )
}

async function waitForTerminalSessionDetached(page: Page, sessionId: string): Promise<void> {
  await page
    .locator(`[data-terminal-output-tail][data-terminal-session-id="${sessionId}"]`)
    .waitFor({ state: 'detached' })
}

async function waitForCurrentWorkspace(workspace: Locator): Promise<void> {
  const ariaCurrent = await pollUntilState({
    description: 'selected branch workspace to become current',
    observe: () => workspace.getAttribute('aria-current'),
    accept: (value) => value === 'page',
    timeoutMs: 10_000
  })

  expect(ariaCurrent).toBe('page')
}

async function waitForRestoredTerminalSurface(page: Page, sessionId: string): Promise<void> {
  await page.waitForFunction((targetSessionId) => {
    const outputTail = document.querySelector<HTMLElement>(
      `[data-terminal-output-tail][data-terminal-session-id="${targetSessionId}"]`
    )
    const viewport = outputTail
      ?.closest('.terminal-output-shell')
      ?.querySelector<HTMLElement>('.terminal-viewport')
    const surface = viewport?.querySelector<HTMLElement>('.xterm')
    return (
      viewport?.dataset.terminalContentReady === 'true' &&
      viewport.dataset.terminalAttachedSessionId === targetSessionId &&
      Boolean(surface && getComputedStyle(surface).opacity === '1')
    )
  }, sessionId)
}

async function scrollTerminalToTop(page: Page, sessionId: string): Promise<void> {
  const didFocusTerminal = await page.evaluate((targetSessionId) => {
    const outputTail = document.querySelector<HTMLElement>(
      `[data-terminal-output-tail][data-terminal-session-id="${targetSessionId}"]`
    )
    const terminalViewport = outputTail
      ?.closest('.terminal-output-shell')
      ?.querySelector<HTMLElement>('.terminal-viewport')

    if (!terminalViewport) {
      return false
    }

    terminalViewport.focus()
    return true
  }, sessionId)

  if (!didFocusTerminal) {
    throw new Error('The terminal viewport is not attached to the current session.')
  }
  for (let pageIndex = 0; pageIndex < 10; pageIndex += 1) {
    await page.keyboard.press('Shift+PageUp')
  }
}

async function waitForVisibleXtermText(
  page: Page,
  sessionId: string,
  expectedText: string
): Promise<void> {
  const outputTail = page.locator(
    `[data-terminal-output-tail][data-terminal-session-id="${sessionId}"]`
  )
  const terminal = page
    .locator('.terminal-output-shell')
    .filter({ has: outputTail })
    .locator('.terminal-viewport')
  await ensureTerminalDomRenderer(terminal)
  await page.waitForFunction(
    ({ expectedText, sessionId }) => {
      const outputTail = document.querySelector<HTMLElement>(
        `[data-terminal-output-tail][data-terminal-session-id="${sessionId}"]`
      )

      return (
        outputTail
          ?.closest('.terminal-output-shell')
          ?.querySelector<HTMLElement>('.xterm-rows')
          ?.textContent?.includes(expectedText) ?? false
      )
    },
    { expectedText, sessionId }
  )
}

async function expectCurrentGitBranch(directory: string, branchName: string): Promise<void> {
  await pollUntilState({
    description: `Git branch ${branchName} in ${directory}`,
    observe: async () => (await execGit(directory, ['branch', '--show-current'])).stdout.trim(),
    accept: (currentBranch) => currentBranch === branchName,
    intervalMs: 100,
    timeoutMs: 5_000
  })
}

async function execGit(directory: string, args: readonly string[]) {
  return execFileAsync('git', [...args], {
    cwd: directory,
    env: createGitProcessEnvironment()
  })
}

function createGitProcessEnvironment(): NodeJS.ProcessEnv {
  const env = { ...process.env }

  for (const variableName of gitLocalEnvironmentVariables) {
    delete env[variableName]
  }

  return env
}

function branchWorktreeDirectory(projectDirectory: string, branchName: string): string {
  return join(projectWorktreesDirectory(projectDirectory), ...branchName.split('/'))
}

function projectWorktreesDirectory(projectDirectory: string): string {
  return join(dirname(projectDirectory), 'worktrees', basename(projectDirectory))
}
