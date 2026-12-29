// @vitest-environment node

import { execFile } from 'node:child_process'
import { writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'

import type { ElectronApplication, Locator, Page } from 'playwright'

import { selectProjectStyle } from '../support/e2eProjectSidebar'
import {
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources,
  type E2eWorkbench
} from '../support/e2eWorkbench'
import { pollUntilState } from '../support/e2ePolling'
import {
  createE2eTerminalEnvironment,
  createE2eNodeScriptCommand,
  waitForTerminalShellReady
} from '../support/e2eTerminal'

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

describe('service port management across worktrees e2e', () => {
  let workbench: E2eWorkbench
  let electronApp: ElectronApplication
  let page: Page
  let resources: E2eScenarioResources

  beforeEach(async () => {
    resources = {}
    workbench = await createE2eWorkbench('cleancode-service-port-worktrees-e2e')
    resources.workbench = workbench
    await initializeGitProjectWithHttpService(workbench.projectDirectory)
    electronApp = await launchApp(workbench, {
      environment: createE2eTerminalEnvironment()
    })
    resources.electronApp = electronApp
    page = await electronApp.firstWindow()
    resources.page = page
    await page.waitForLoadState('domcontentloaded')
    await selectProjectStyle(page, '树状')
    await page.emulateMedia({ reducedMotion: 'reduce' })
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
    'keeps authoritative endpoints when two worktrees share one preferred port',
    async () => {
      await expectDesktopRuntime(page)
      await page.getByRole('button', { name: '添加项目' }).click()

      const preferredPort = await findAvailableLoopbackPort()
      const projectCard = page.getByRole('group', {
        name: `项目 ${basename(workbench.projectDirectory)}`
      })

      await createBranchWorkspace(projectCard, 'feature/service-one')
      const firstTerminal = await createPreferredHttpServiceTerminal(page, preferredPort)
      const firstEndpoint = await waitForActualServiceAddress(firstTerminal)

      expect(firstEndpoint).toBe(`http://127.0.0.1:${preferredPort}`)
      expect(await firstTerminal.getByText(/首选 .*已占用，已改用/).count()).toBe(0)

      await createBranchWorkspace(projectCard, 'feature/service-two')
      await firstTerminal.waitFor({ state: 'detached' })

      const secondTerminal = await createPreferredHttpServiceTerminal(page, preferredPort)
      const secondEndpoint = await waitForActualServiceAddress(secondTerminal)
      const fallbackPort = Number(new URL(secondEndpoint).port)

      expect(secondEndpoint).not.toBe(firstEndpoint)
      expect(fallbackPort).not.toBe(preferredPort)
      expect(secondEndpoint).toBe(`http://127.0.0.1:${fallbackPort}`)
      await secondTerminal
        .getByText(`首选 ${preferredPort} 已占用，已改用 ${fallbackPort}`)
        .waitFor()

      const firstWorkspace = projectCard.getByRole('button', {
        name: /feature\/service-one.*独立工作区/
      })
      await firstWorkspace.click()
      await waitForLocatorAttribute(
        firstWorkspace,
        'aria-current',
        'page',
        'first service workspace to become current'
      )
      await secondTerminal.waitFor({ state: 'detached' })

      await firstTerminal.waitFor()
      await expectActualServiceAddress(firstTerminal, firstEndpoint)
      expect(await firstTerminal.getByText(/首选 .*已占用，已改用/).count()).toBe(0)
    },
    electronScenarioTimeoutMs
  )

  it(
    'reuses a fixed port after the stopped worktree run settles while switching workspaces',
    async () => {
      await expectDesktopRuntime(page)
      await page.getByRole('button', { name: '添加项目' }).click()

      const fixedPort = await findAvailableLoopbackPort()
      const projectCard = page.getByRole('group', {
        name: `项目 ${basename(workbench.projectDirectory)}`
      })
      await projectCard.waitFor()
      const mainTerminal = await createHttpServiceTerminal(page, fixedPort, 'fixed', false)

      await createBranchWorkspace(projectCard, 'feature/service-stop')
      await mainTerminal.waitFor({ state: 'detached' })
      const branchTerminal = await createHttpServiceTerminal(page, fixedPort, 'fixed', true)
      await expectActualServiceAddress(branchTerminal, `http://127.0.0.1:${fixedPort}`)

      const mainWorkspace = projectCard.getByRole('button', {
        name: '切换到默认工作区 main'
      })
      await mainWorkspace.click()
      await waitForLocatorAttribute(
        mainWorkspace,
        'aria-current',
        'page',
        'main workspace to become current'
      )
      await branchTerminal.waitFor({ state: 'detached' })

      await launchConfiguredTerminal(mainTerminal)
      await page.getByText('启动命令失败', { exact: true }).waitFor()
      await page.getByRole('button', { name: '关闭“启动命令失败”通知' }).click()

      const branchWorkspace = projectCard.getByRole('button', {
        name: /feature\/service-stop.*独立工作区/
      })
      await branchWorkspace.click()
      await waitForLocatorAttribute(
        branchWorkspace,
        'aria-current',
        'page',
        'service branch workspace to become current'
      )
      await mainTerminal.waitFor({ state: 'detached' })

      await branchTerminal.getByRole('button', { name: 'Terminal 1 更多终端操作' }).click()
      const stopAction = page.getByRole('menuitem', {
        name: 'Terminal 1 停止当前命令'
      })
      await stopAction.click()
      // Stopping returns focus to the terminal. Reopening the menu can race that
      // focus transfer; endpoint removal and successful port reuse prove completion.
      await page.getByRole('menu', { name: 'Terminal 1 更多终端操作' }).waitFor({ state: 'hidden' })
      await branchTerminal
        .getByLabel('实际服务地址', { exact: true })
        .waitFor({ state: 'detached' })

      await mainWorkspace.click()
      await waitForLocatorAttribute(
        mainWorkspace,
        'aria-current',
        'page',
        'main workspace to become current after service stop'
      )
      await branchTerminal.waitFor({ state: 'detached' })

      await launchConfiguredTerminal(mainTerminal)
      await expectActualServiceAddress(mainTerminal, `http://127.0.0.1:${fixedPort}`)
      expect(await page.getByText('启动命令失败', { exact: true }).count()).toBe(0)
    },
    electronScenarioTimeoutMs
  )
})

async function createBranchWorkspace(projectCard: Locator, branchName: string): Promise<void> {
  await projectCard.getByRole('button', { name: '新建分支工作区' }).click()
  await projectCard.getByLabel('分支名称').fill(branchName)
  await projectCard.getByRole('button', { name: '创建 Worktree' }).click()
  const workspace = projectCard.getByRole('button', {
    name: new RegExp(`${escapeRegExp(branchName)}.*独立工作区`)
  })
  await workspace.waitFor()
  await waitForLocatorAttribute(
    workspace,
    'aria-current',
    'page',
    `${branchName} workspace to become current`
  )
}

async function createPreferredHttpServiceTerminal(
  page: Page,
  preferredPort: number
): Promise<Locator> {
  return createHttpServiceTerminal(page, preferredPort, 'preferred', true)
}

async function createHttpServiceTerminal(
  page: Page,
  port: number,
  policy: 'fixed' | 'preferred',
  shouldStart: boolean
): Promise<Locator> {
  // Configure through the public application boundary; editor layout and motion
  // belong to the isolated terminal-metadata-layout integration test.
  const blockId = await page.evaluate(
    async ({ port, policy, command }) => {
      const api = window.cleancode!
      const workbench = (await api.listWorkbenches())[0]!
      const scope = {
        projectDirectory: workbench.project.directory,
        workspaceId: workbench.graph.workspaceId
      }
      const graph = await api.createTerminalBlock({
        ...scope,
        name: 'Terminal 1',
        description: '',
        position: { x: 240, y: 180 }
      })
      const block = graph.blocks.find((entry) => entry.name === 'Terminal 1')!
      await api.updateTerminalDefinition({
        ...scope,
        blockId: block.id,
        name: block.name,
        description: '',
        launchCommand: command,
        executionConfig: {
          mode: 'service',
          readiness: { type: 'tcp' },
          readinessTimeoutMs: 30000,
          port: {
            protocol: 'http',
            policy: { type: policy, port },
            binding: { type: 'environment', variableName: 'PORT' }
          }
        }
      })
      return block.id
    },
    {
      port,
      policy,
      command: createE2eNodeScriptCommand('service-fixture.mjs', [], { replaceShell: true })
    }
  )
  // Refresh the renderer projection after preparing the persisted definition.
  await page.reload()
  const terminal = page.locator(`[data-terminal-block-id="${blockId}"]`)
  await terminal.waitFor()
  const shellSessionId = await waitForTerminalShellReady(page, 'Terminal 1')
  await waitForLocatorAttribute(
    terminal.getByLabel('Terminal 1 文本输出', { exact: true }),
    'data-terminal-session-id',
    shellSessionId,
    'the prepared service terminal to own the ready shell'
  )
  if (shouldStart) await launchConfiguredTerminal(terminal)
  return terminal
}

async function launchConfiguredTerminal(terminal: Locator): Promise<void> {
  const launchAction = terminal.getByRole('button', { name: 'Terminal 1 启动命令' })
  await waitForLocatorAttribute(
    launchAction,
    'data-launch-command-state',
    'configured',
    'service terminal launch command to become configured'
  )
  const output = terminal.getByLabel('Terminal 1 文本输出', { exact: true })
  const readSessionId = () => output.getAttribute('data-terminal-session-id')
  const previousSessionId = await pollUntilState({
    description: 'service terminal to have an existing session',
    observe: readSessionId,
    accept: Boolean,
    timeoutMs: 10_000
  })
  // A restored session ID may be visible while recovery still disables launch.
  await launchAction.and(terminal.locator('button:enabled')).press('Space')
  await pollUntilState({
    description: `service terminal to replace session ${previousSessionId}`,
    observe: readSessionId,
    accept: (sessionId) => Boolean(sessionId && sessionId !== previousSessionId),
    timeoutMs: 30_000
  })
}

async function waitForActualServiceAddress(terminal: Locator): Promise<string> {
  const address = terminal.getByLabel('实际服务地址', { exact: true })
  await address.waitFor()

  return (await address.textContent())?.trim() ?? ''
}

async function expectActualServiceAddress(
  terminal: Locator,
  expectedAddress: string
): Promise<void> {
  const address = terminal.getByLabel('实际服务地址', { exact: true })

  const actualAddress = await pollUntilState({
    description: `actual service address to become ${expectedAddress}`,
    observe: async () => (await address.textContent())?.trim() ?? '',
    accept: (currentAddress) => currentAddress === expectedAddress,
    intervalMs: 50,
    timeoutMs: 10_000
  })

  expect(actualAddress).toBe(expectedAddress)
}

async function waitForLocatorAttribute(
  locator: Locator,
  name: string,
  expectedValue: string,
  description: string
): Promise<void> {
  const value = await pollUntilState({
    description,
    observe: () => locator.getAttribute(name),
    accept: (currentValue) => currentValue === expectedValue,
    intervalMs: 50,
    timeoutMs: 10_000
  })

  expect(value).toBe(expectedValue)
}

async function initializeGitProjectWithHttpService(directory: string): Promise<void> {
  await execGit(directory, ['init', '--initial-branch=main'])
  await execGit(directory, ['config', 'user.email', 'test@example.com'])
  await execGit(directory, ['config', 'user.name', 'Test User'])
  await writeFile(join(directory, 'README.md'), 'service port e2e fixture\n', 'utf8')
  await writeFile(join(directory, 'service-fixture.mjs'), httpServiceFixtureSource, 'utf8')
  await execGit(directory, ['add', 'README.md', 'service-fixture.mjs'])
  await execGit(directory, ['commit', '-m', 'initial service fixture'])
}

async function findAvailableLoopbackPort(): Promise<number> {
  const server = createServer()

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen({ host: '127.0.0.1', port: 0 }, resolve)
  })

  const address = server.address()
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  )

  if (!address || typeof address === 'string') {
    throw new Error('The E2E port probe did not return a TCP address.')
  }

  return address.port
}

function execGit(directory: string, args: readonly string[]) {
  return execFileAsync('git', [...args], {
    cwd: directory,
    env: createGitProcessEnvironment()
  })
}

function createGitProcessEnvironment(): NodeJS.ProcessEnv {
  const environment = { ...process.env }

  for (const variableName of gitLocalEnvironmentVariables) {
    delete environment[variableName]
  }

  return environment
}

function projectWorktreesDirectory(projectDirectory: string): string {
  return join(dirname(projectDirectory), 'worktrees', basename(projectDirectory))
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const httpServiceFixtureSource = `
import { createServer } from 'node:http'

const port = Number(process.env.PORT)

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port')
}

const server = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/plain' })
  response.end('cleancode service port e2e')
})

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(\`CLEANCODE_E2E_HTTP_READY:\${port}\\n\`)
})

let stopping = false
function stop() {
  if (stopping) return
  stopping = true
  server.closeAllConnections?.()
  server.close(() => process.exit(0))
}

process.stdin.setRawMode?.(true)
process.stdin.resume()
process.stdin.on('data', (data) => {
  if (data.includes(3)) stop()
})
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
`
