// @vitest-environment node

import type { ElectronApplication, Page } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FileSystemAgentProviderPreferencesRepository } from '../../src/contexts/agent/infrastructure/persistence/FileSystemAgentProviderPreferencesRepository'
import * as projectTodo from '../support/projectTodoE2e'

import {
  installFakeCodexCli,
  readFakeCodexCliReports,
  type FakeCodexCliFixture,
  type FakeCodexCliReport
} from '../fixtures/contexts/agent/fakeCodexCli'
import {
  closeElectronApp,
  createE2eWorkbench,
  electronLaunchTimeoutMs,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  readAuthenticatedTerminalProviderMetadata,
  readOnlyJsonFile,
  teardownE2eScenario,
  waitForProcessIdExit,
  type E2eScenarioResources,
  type E2eWorkbench
} from '../support/e2eWorkbench'
import {
  agentLaunchReadyTimeoutMs,
  agentCliReadyTimeoutMs,
  waitForAgentLaunchReady,
  waitForAgentTerminalReady,
  type AgentLaunchReadySnapshot
} from '../support/e2eAgentRuntime'
import { pollUntilState } from '../support/e2ePolling'
import { createE2eTerminalEnvironment, prependE2ePath } from '../support/e2eTerminal'
import {
  readWebgl2Availability,
  readXtermInkRatio,
  readXtermRasterProjection,
  readXtermRendererState
} from '../support/terminalRasterE2e'
import { setCanvasZoomToMaximum } from '../support/workbenchNodeCreationE2e'

describe('Codex Agent session e2e', () => {
  let electronApp: ElectronApplication
  let fakeCodex: FakeCodexCliFixture
  let page: Page
  let resources: E2eScenarioResources
  let workbench: E2eWorkbench

  beforeEach(async ({ task }) => {
    resources = {}
    workbench = await createE2eWorkbench('cleancode-codex-agent-e2e')
    resources.workbench = workbench
    fakeCodex = await installFakeCodexCli(workbench.appStateDirectory)
    // The renderer discovers creatable Providers at startup, before any page-level setup.
    const preferences = new FileSystemAgentProviderPreferencesRepository(
      join(workbench.appStateDirectory, 'agent-provider-preferences.json')
    )
    await preferences.save({
      ...(await preferences.load()),
      providerOverrides: {
        codex: { executable: fakeCodex.executablePath, argumentsText: '', environment: {} }
      }
    })
    electronApp = await launchApp(workbench, {
      environment: {
        ...createAgentProviderEnvironment(fakeCodex),
        CLEANCODE_FAKE_CODEX_CAPTURE_PROMPT: task.name.includes('path references')
          ? 'text'
          : task.name.includes('drops a to-do')
            ? '1'
            : '0',
        CLEANCODE_FAKE_CODEX_RASTER: task.name.includes('backing density') ? '1' : '0'
      }
    })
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
    'drops a to-do with original images into exactly one Agent and honors the TODO send setting',
    async () => {
      await page.getByRole('button', { name: '添加项目' }).click()
      await createCodexAgentAndWaitForLaunch(page)
      const first = await waitForCodexLaunch(fakeCodex.reportPath, 1)
      const firstTerminal = await waitForAgentTerminalReady(page)
      await page.getByRole('button', { name: '新建 Agent', exact: true }).click()
      await waitForAgentCount(page, 2)
      const second = await waitForCodexLaunch(fakeCodex.reportPath, 2)
      const node = page.locator(
        `[data-agent-console-node]:not([data-agent-console-node="${firstTerminal.agentId}"])`
      )
      const input = node.locator('.xterm-helper-textarea')
      await input.focus()
      await page.keyboard.type('existing draft ')
      await projectTodo.captureTodoWithReferences(page)
      await page.getByRole('button', { name: '记一条' }).click()
      const neighbor = page.getByRole('textbox', { name: '待办内容' })
      await neighbor.fill('旁边的待办')
      await neighbor.press('Escape')
      const title = page.getByRole('button', { name: '调整筛选栏', exact: true })
      await title.click()
      const note = page.getByRole('textbox', { name: '备注' })
      await note.fill('保留完整备注')
      await page.getByRole('textbox', { name: '工作区分支名' }).fill('feature/filter-layout')
      const gif = 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
      await note.evaluate((el, data) => {
        const transfer = new DataTransfer()
        transfer.items.add(
          new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'ref.gif', {
            type: 'image/gif'
          })
        )
        const bitmap =
          'Qk06AAAAAAAAADYAAAAoAAAAAQAAAAEAAAABABgAAAAAAAQAAAATCwAAEwsAAAAAAAAAAAAABBTIAA=='
        transfer.items.add(
          new File([Uint8Array.from(atob(bitmap), (c) => c.charCodeAt(0))], 'old.bmp', {
            type: 'image/bmp'
          })
        )
        el.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
        )
      }, gif)
      await page.locator('.todo-thumbnail').nth(2).waitFor()
      await note.press('Escape')
      await page.evaluate(() => {
        const native = DataTransfer.prototype.setDragImage
        DataTransfer.prototype.setDragImage = function (element, x, y) {
          native.call(this, element, x, y)
          const preview = element.cloneNode(true) as HTMLElement
          preview.id = 'captured-todo-drag-image'
          preview.style.top = '84px'
          preview.style.left = '40%'
          document.body.append(preview)
          DataTransfer.prototype.setDragImage = native
        }
      })
      const drop = () =>
        title.dragTo(node.locator('.agent-console'), {
          targetPosition: { x: 30, y: 60 },
          steps: 12
        })
      await drop()
      await node.locator('.xterm-helper-textarea:focus').waitFor()
      await page.keyboard.type('after-fill')
      const draft = await waitForTypedMarker('after-fill')
      expect(draft).not.toContain('feature/filter-layout')
      const begin = '\x1b[200~',
        end = '\x1b[201~'
      const body = '\r调整筛选栏\r保留完整备注\rhttps://example.org/filter'
      expect(draft).toContain('existing draft ' + begin)
      expect(draft).toContain(begin + body + end + 'after-fill')
      expect(draft).not.toContain('旁边的待办')
      const preview = page.locator('#captured-todo-drag-image')
      expect(await preview.innerText()).toBe('调整筛选栏')
      const bounds = await preview.boundingBox()
      expect(bounds!.height).toBeLessThan(50)
      expect(bounds!.width).toBeLessThanOrEqual(260)
      await preview.screenshot({ path: 'test-results/todo-agent-drop/drag-preview.png' })
      await preview.evaluate((element) => element.remove())
      const images = (await readFakeCodexCliReports(fakeCodex.reportPath))
        .filter((report) => report.kind === 'image-attachment' && report.pid === second.pid)
        .map((report) => report.imagePath!)
      expect(images).toHaveLength(3)
      expect((await readFile(images[0]!)).subarray(1, 4).toString()).toBe('PNG')
      expect(await readFile(images[1]!, 'base64')).toBe(gif)
      const converted = await readFile(images[2]!)
      expect(converted.subarray(1, 4).toString()).toBe('PNG')
      expect([converted.readUInt32BE(16), converted.readUInt32BE(20)]).toEqual([1, 1])
      await projectTodo.checkSelectedTextDrop(page, node, waitForTypedMarker, 'fill')

      await page.getByRole('complementary').getByRole('button', { name: '收起待办清单' }).click()
      await page.getByRole('button', { name: '设置', exact: true }).click()
      await page.getByRole('button', { name: '用户界面', exact: true }).click()
      const todoSettings = page.getByRole('region', { name: 'TODO', exact: true })
      await todoSettings.getByRole('radio', { name: '填入输入框', checked: true }).waitFor()
      await page.getByRole('radio', { name: '直接发送' }).click()
      await page.getByRole('radio', { name: '直接发送', checked: true }).waitFor()
      await todoSettings.locator('[role="radiogroup"][data-motion-state="idle"]').waitFor()
      await page
        .getByRole('dialog', { name: '设置' })
        .screenshot({ path: 'test-results/todo-agent-drop/settings.png' })
      await page.getByRole('button', { name: '返回工作区' }).click()
      await page.getByRole('button', { name: '打开待办清单' }).click()
      await drop()
      await node.locator('.xterm-helper-textarea:focus').waitFor()
      await page.keyboard.type('after-send')
      const sent = await waitForTypedMarker('after-send')
      expect(sent).not.toContain('feature/filter-layout')
      expect(sent).toContain(begin + body + end + '\rafter-send')
      expect(sent.split(begin + body + end)).toHaveLength(3)
      const reports = await readFakeCodexCliReports(fakeCodex.reportPath)
      expect(inputFor(first.pid, reports)).not.toContain('调整筛选栏')
      expect(
        reports
          .filter((report) => report.kind === 'image-attachment')
          .map((report) => report.imagePath)
      ).toEqual([...images, ...images])
      await projectTodo.checkIndividualTodoDrops(page, node, images[2]!, waitForTypedMarker)
      await projectTodo.checkSelectedTextDrop(page, node, waitForTypedMarker, 'send')
      expect(await page.locator('.todo-row[data-status="todo"]').count()).toBe(2)

      function waitForTypedMarker(marker: string) {
        return pollUntilState({
          description: 'typed prompt marker ' + marker,
          timeoutMs: agentLaunchReadyTimeoutMs,
          observe: async () =>
            inputFor(second.pid, await readFakeCodexCliReports(fakeCodex.reportPath)),
          accept: (text) => text.includes(marker)
        })
      }
    },
    electronScenarioTimeoutMs
  )

  it(
    'drops a to-do into a text-only input with readable image path references',
    async () => {
      await page.getByRole('button', { name: '添加项目' }).click()
      await createCodexAgentAndWaitForLaunch(page)
      const { pid } = await waitForCodexLaunch(fakeCodex.reportPath, 1)
      const consoleNode = page.locator('.agent-console')
      await consoleNode.locator('.xterm-helper-textarea').focus()
      await page.keyboard.type('existing draft ')
      await projectTodo.captureTodoWithReferences(page)
      const title = page.getByRole('button', { name: '调整筛选栏', exact: true })
      await title.click()
      const note = page.getByRole('textbox', { name: '备注' })
      await note.fill('这张图供参考')
      await note.press('Escape')
      await title.dragTo(consoleNode, { targetPosition: { x: 30, y: 60 }, steps: 12 })
      await consoleNode.locator('.xterm-helper-textarea:focus').waitFor()
      const marker = 'end-of-draft'
      await page.keyboard.type(marker)
      const input = await pollUntilState({
        description: 'text-only Agent to receive the complete editable draft',
        timeoutMs: agentLaunchReadyTimeoutMs,
        observe: async () => inputFor(pid, await readFakeCodexCliReports(fakeCodex.reportPath)),
        accept: (value) => value.endsWith(marker)
      })
      const prefix = 'existing draft 调整筛选栏 这张图供参考 https://example.org/filter 参考图片 '
      expect(input).toContain(prefix)
      const path = input.slice(input.indexOf(prefix) + prefix.length, -marker.length)
      expect(path).toMatch(/\.png$/u)
      expect((await readFile(path)).subarray(1, 4).toString()).toBe('PNG')
    },
    electronScenarioTimeoutMs
  )

  // Proves shutdown hooks, persisted Agent identity and restart launch agree across processes.
  // The isolated CLI store and launch argv are the oracle; scenario teardown owns all resources.
  it(
    'reopens the same empty Agent without resuming an unmaterialized thread',
    async () => {
      await writeFile(fakeCodex.savedThreadsPath, '[]', 'utf8')
      await page.getByRole('button', { name: '添加项目' }).click()
      await createCodexAgentAndWaitForLaunch(page)
      await waitForCodexLaunch(fakeCodex.reportPath, 1)
      const agentId = await page
        .locator('[data-agent-console-node]')
        .getAttribute('data-agent-console-node')
      expect(agentId).toBeTruthy()
      const provider = await readAuthenticatedTerminalProviderMetadata(workbench.appStateDirectory)
      expect(provider).not.toBeNull()

      await closeElectronApp(electronApp)
      resources.electronApp = undefined
      resources.page = undefined
      // Electron's exit does not prove its detached Provider has finished shutdown.
      // This scenario owns no retained terminals, so await that process before reopening.
      await waitForProcessIdExit(provider!.processId, 5_000)
      await waitForCodexSessionEnd(fakeCodex.reportPath, fakeCodex.sessionId)
      // The CLI has allocated an identity, but its transcript store is still empty.
      await waitForCodexConversationBinding(workbench, fakeCodex.sessionId)

      electronApp = await launchApp(workbench, {
        environment: createAgentProviderEnvironment(fakeCodex)
      })
      resources.electronApp = electronApp
      page = await electronApp.firstWindow()
      resources.page = page
      await page.waitForLoadState('domcontentloaded')
      await waitForAgentCount(page, 1)
      const restored = await waitForCodexLaunch(fakeCodex.reportPath, 2)
      expect(restored.args).not.toContain('resume')
      expect(
        await page.locator('[data-agent-console-node]').getAttribute('data-agent-console-node')
      ).toBe(agentId)
    },
    electronScenarioTimeoutMs
  )

  it(
    'keeps the Agent WebGL surface visible while raising its backing density',
    async () => {
      await expectDesktopRuntime(page)
      await page.getByRole('button', { name: '添加项目' }).click()
      await waitForAgentCount(page, 0)
      await createCodexAgentAndWaitForLaunch(page)

      const terminal = page.locator('[data-agent-console-node] .agent-terminal-viewport').first()
      await waitForCodexLaunch(fakeCodex.reportPath, 1)
      const rendererState = await pollUntilState({
        description: 'Agent terminal renderer activation',
        observe: () => readXtermRendererState(terminal),
        accept: (state) => state.ready && ['dom', 'webgl'].includes(state.renderer),
        intervalMs: 50,
        timeoutMs: 10_000
      })
      const webgl2Available = await readWebgl2Availability(page)
      if (rendererState.renderer !== 'webgl' && webgl2Available) {
        throw new Error(`Expected Agent WebGL renderer, received ${rendererState.renderer}.`)
      }
      const initialProjection =
        rendererState.renderer === 'webgl'
          ? await pollUntilState({
              description: 'Agent baseline WebGL backing store',
              observe: () => readXtermRasterProjection(terminal),
              accept: (projection) =>
                projection !== null &&
                projection.renderer === 'webgl' &&
                projection.rasterScale === 1,
              intervalMs: 50,
              timeoutMs: 10_000
            })
          : null
      await pollUntilState({
        description: 'visible Agent terminal pixels before canvas zoom',
        observe: () => readXtermInkRatio(page, terminal),
        accept: (ratio) => ratio > 0.02,
        intervalMs: 50,
        retryObservationErrors: true,
        timeoutMs: 10_000
      })

      expect(await setCanvasZoomToMaximum(page, workbench.projectDirectory)).toBeCloseTo(1.6, 2)
      const zoomedProjection =
        rendererState.renderer === 'webgl'
          ? await pollUntilState({
              description: 'Agent high-density WebGL backing store',
              observe: () => readXtermRasterProjection(terminal),
              accept: (projection) =>
                projection !== null &&
                projection.renderer === 'webgl' &&
                Math.abs(projection.rasterScale - projection.zoom) < 0.001 &&
                projection.zoom >= 1.599 &&
                Math.abs(
                  projection.backingWidth - projection.displayWidth * projection.devicePixelRatio
                ) < 1,
              intervalMs: 50,
              timeoutMs: 10_000
            })
          : null
      const afterInkRatio = await pollUntilState({
        description: 'visible Agent terminal pixels after canvas zoom',
        observe: () => readXtermInkRatio(page, terminal),
        accept: (ratio) => ratio > 0.02,
        intervalMs: 50,
        retryObservationErrors: true,
        timeoutMs: 10_000
      })

      if (rendererState.renderer === 'webgl') {
        expect(initialProjection).not.toBeNull()
        expect(zoomedProjection).not.toBeNull()
        expect(zoomedProjection!.backingDensity).toBeGreaterThanOrEqual(
          zoomedProjection!.devicePixelRatio * 0.98
        )
      } else {
        expect(rendererState.renderer).toBe('dom')
        expect(webgl2Available).toBe(false)
      }
      expect(afterInkRatio).toBeGreaterThan(0.02)
    },
    electronScenarioTimeoutMs
  )

  it(
    'restores a Codex session selected through /resume even when no later turn completes',
    async () => {
      await expectDesktopRuntime(page)
      await page.getByRole('button', { name: '添加项目' }).click()
      await waitForAgentCount(page, 0)
      const firstLaunchRuntime = await createCodexAgentAndWaitForLaunch(page)

      const firstLaunch = await waitForCodexLaunch(
        fakeCodex.reportPath,
        1,
        agentLaunchReadyTimeoutMs
      )
      expect(firstLaunch.sessionId).toBe(fakeCodex.sessionId)
      expect(firstLaunch.args).not.toContain('resume')
      expect(
        await page
          .locator('[data-agent-console-node] .agent-terminal-viewport')
          .getAttribute('data-agent-terminal-session-id')
      ).toBe(firstLaunchRuntime.sessionId)
      if (!firstLaunch.sessionEndHookTrusted) {
        throw new Error(
          `Codex session started without its precisely trusted SessionEnd Hook: ${JSON.stringify(
            await readFakeCodexCliReports(fakeCodex.reportPath)
          )}`
        )
      }

      const codexTerminal = page
        .locator('[data-agent-console-node]')
        .filter({ has: page.getByRole('img', { name: 'Codex' }) })
        .locator('.agent-terminal-viewport')
      const mcpSwitch = { name: 'CleanCode MCP' }
      await page.getByRole('switch', { ...mcpSwitch, checked: true }).click()
      await page.getByRole('switch', { ...mcpSwitch, checked: false }).click()
      await page.getByRole('switch', { ...mcpSwitch, checked: true }).waitFor()
      expect(await codexTerminal.getAttribute('data-agent-terminal-session-id')).toBe(
        firstLaunchRuntime.sessionId
      )
      await codexTerminal.click()
      await enterCodexResumeCommand(electronApp, page)
      await page.keyboard.press('Enter')
      await waitForCodexResumeSelection(fakeCodex.reportPath, fakeCodex.switchSessionId)
      const reports = await readFakeCodexCliReports(fakeCodex.reportPath)
      expect(reports.find((report) => report.kind === 'resume')?.pid).toBe(firstLaunch.pid)
      expect(
        (await readFakeCodexCliReports(fakeCodex.reportPath)).filter(
          (report) => report.kind === 'session-end-hook'
        )
      ).toHaveLength(0)
      try {
        await waitForCodexConversationBinding(workbench, fakeCodex.switchSessionId)
      } catch (cause) {
        const protocolReports = (await readFakeCodexCliReports(fakeCodex.reportPath))
          .filter((report) => ['app-server', 'app-server-request', 'resume'].includes(report.kind))
          .map(({ kind, pid, method, cursor, sessionId }) => ({
            kind,
            pid,
            method,
            cursor,
            sessionId
          }))
        throw new Error(`Codex /resume protocol: ${JSON.stringify(protocolReports)}`, { cause })
      }
      expect(
        (await readFakeCodexCliReports(fakeCodex.reportPath)).some(
          (report) =>
            report.kind === 'app-server-request' &&
            report.method === 'thread/list' &&
            report.cursor === 'switch-session'
        )
      ).toBe(true)

      async function expectResumedTitle() {
        const title = 'renamed thread | containing separator'
        await page.getByRole('radio', { name: '会话', exact: true }).click()
        const row = page
          .getByRole('region', { name: '会话', exact: true })
          .locator('.sidebar-session', { hasText: title })
        await row.waitFor({ timeout: agentLaunchReadyTimeoutMs })
        expect(await row.textContent()).toBe(title)
        expect(await page.locator('.agent-console-actions__title').first().textContent()).toBe(
          'Agent 1'
        )
        await page.getByRole('radio', { name: '项目', exact: true }).click()
      }

      await expectResumedTitle()
      await closeElectronApp(electronApp)
      resources.electronApp = undefined
      resources.page = undefined
      await waitForCodexSessionEnd(fakeCodex.reportPath, fakeCodex.switchSessionId)
      await waitForCodexConversationBinding(workbench, fakeCodex.switchSessionId)
      const shutdownReports = await readFakeCodexCliReports(fakeCodex.reportPath)
      expect(shutdownReports.filter((report) => report.kind === 'session-end-hook')).toEqual([
        expect.objectContaining({ sessionId: fakeCodex.switchSessionId }),
        expect.objectContaining({ sessionId: fakeCodex.sessionId })
      ])
      expect(shutdownReports.some((report) => report.kind === 'hook-error')).toBe(false)
      const firstExit = shutdownReports.find(
        (report) => report.kind === 'exit' && report.sessionId === fakeCodex.switchSessionId
      )
      expect(firstExit?.exitReason).toBe('quit')

      const restoredLaunchRuntime = await launchRestoredElectronApp()
      await expectResumedTitle()
      const restoredLaunch = await waitForCodexLaunch(
        fakeCodex.reportPath,
        2,
        agentLaunchReadyTimeoutMs
      )
      expect(restoredLaunch.args).toEqual(
        expect.arrayContaining(['resume', fakeCodex.switchSessionId])
      )
      expect(restoredLaunch.sessionId).toBe(fakeCodex.switchSessionId)
      expect(
        await page
          .locator('[data-agent-console-node] .agent-terminal-viewport')
          .getAttribute('data-agent-terminal-session-id')
      ).toBe(restoredLaunchRuntime.sessionId)

      async function launchRestoredElectronApp() {
        electronApp = await launchApp(workbench, {
          environment: createAgentProviderEnvironment(fakeCodex)
        })
        resources.electronApp = electronApp
        page = await electronApp.firstWindow()
        resources.page = page
        await page.waitForLoadState('domcontentloaded')
        await waitForAgentCount(page, 1)
        return waitForAgentTerminalReady(page)
      }
    },
    electronScenarioTimeoutMs
  )
})

async function enterCodexResumeCommand(
  electronApp: ElectronApplication,
  page: Page
): Promise<void> {
  if (process.platform !== 'win32') {
    await page.keyboard.type('/resume')
    return
  }

  const originalClipboard = await electronApp.evaluate(({ clipboard }) => clipboard.readText())
  try {
    await electronApp.evaluate(({ clipboard }) => clipboard.writeText('/resume'))
    await page.keyboard.press('Control+V')
  } finally {
    await electronApp.evaluate(
      ({ clipboard }, text) => clipboard.writeText(text),
      originalClipboard
    )
  }
}

function inputFor(pid: number, reports: readonly FakeCodexCliReport[]) {
  return Buffer.concat(
    reports
      .filter((r) => r.pid === pid && r.kind === 'prompt-input')
      .map((r) => Buffer.from(r.inputBase64!, 'base64'))
  ).toString()
}

function createAgentProviderEnvironment(fakeCodex: FakeCodexCliFixture): NodeJS.ProcessEnv {
  return {
    ...createE2eTerminalEnvironment({ SHELL: fakeCodex.shellPath }),
    CLEANCODE_FAKE_CODEX_REPORT_PATH: fakeCodex.reportPath,
    CLEANCODE_FAKE_CODEX_SESSION_ID: fakeCodex.sessionId,
    CLEANCODE_FAKE_CODEX_SWITCH_SESSION_ID: fakeCodex.switchSessionId,
    CLEANCODE_TEST_DISABLE_AGENT_AUTOSTART: '0',
    PATH: prependE2ePath(fakeCodex.binDirectory)
  }
}

async function waitForAgentCount(page: Page, count: number): Promise<void> {
  await page.waitForFunction(
    (expectedCount) =>
      document.querySelectorAll('[data-agent-console-node]').length === expectedCount,
    count
  )
}

async function waitForAgentTerminals(page: Page, count: number): Promise<void> {
  await page.waitForFunction((expectedCount) => {
    const terminals = document.querySelectorAll('.agent-terminal-viewport')
    return (
      terminals.length === expectedCount &&
      Array.from(terminals).every((terminal) => terminal.querySelector('.xterm-helper-textarea'))
    )
  }, count)
}

async function waitForCodexLaunch(
  reportPath: string,
  expectedCount: number,
  timeoutMs = agentCliReadyTimeoutMs
): Promise<FakeCodexCliReport> {
  return waitForCodexReport(
    reportPath,
    (reports) => {
      const launches = reports.filter((report) => report.kind === 'session')
      return launches.length >= expectedCount ? launches[expectedCount - 1] : undefined
    },
    `Codex launch ${expectedCount}`,
    timeoutMs
  )
}

async function waitForCodexResumeSelection(reportPath: string, sessionId: string): Promise<void> {
  await waitForCodexReport(
    reportPath,
    (reports) =>
      reports.find((report) => report.kind === 'resume' && report.sessionId === sessionId),
    `Codex /resume selection ${sessionId}`
  )
}

async function createCodexAgentAndWaitForLaunch(page: Page): Promise<AgentLaunchReadySnapshot> {
  await page.getByRole('button', { name: '选择默认 Agent' }).click()
  const providerOption = page
    .getByRole('menu', { name: '选择默认 Agent' })
    .getByRole('menuitemradio', { name: 'Codex', exact: true })
  await providerOption.waitFor({ state: 'visible' })

  // Provider discovery and menu preparation must not consume the launch deadline.
  const launchReady = waitForAgentLaunchReady(page)
  await providerOption.click()
  await waitForAgentCount(page, 1)
  await waitForAgentTerminals(page, 1)
  return launchReady
}

async function waitForCodexSessionEnd(reportPath: string, sessionId: string): Promise<void> {
  await waitForCodexReport(
    reportPath,
    (reports) =>
      reports.find(
        (report) => report.kind === 'session-end-hook' && report.sessionId === sessionId
      ),
    `Codex SessionEnd Hook ${sessionId}`
  )
}

async function waitForCodexReport(
  reportPath: string,
  select: (reports: readonly FakeCodexCliReport[]) => FakeCodexCliReport | undefined,
  description: string,
  timeoutMs = agentLaunchReadyTimeoutMs
): Promise<FakeCodexCliReport> {
  const report = await pollUntilState({
    description,
    observe: async () => select(await readFakeCodexCliReports(reportPath)),
    accept: (observation) => observation !== undefined,
    timeoutMs
  })

  if (!report) throw new Error(`The completed ${description} observation was unavailable.`)
  return report
}

async function readCodexProviderSessionRefs(
  workbench: E2eWorkbench
): Promise<readonly CodexProviderSessionRef[]> {
  const store = JSON.parse(
    await readOnlyJsonFile(workbench.appStateDirectory, 'agent-sessions.json')
  ) as {
    workspaces: Array<{
      agents: Array<{
        providerId: string
        providerSessionRef: CodexProviderSessionRef | null
      }>
    }>
  }

  return store.workspaces.flatMap((workspace) =>
    workspace.agents
      .filter((agent) => agent.providerId === 'codex')
      .flatMap((agent) => (agent.providerSessionRef ? [agent.providerSessionRef] : []))
  )
}

async function waitForCodexConversationBinding(
  workbench: E2eWorkbench,
  sessionId: string,
  timeoutMs = agentLaunchReadyTimeoutMs
): Promise<void> {
  await pollUntilState({
    description: `durable Codex conversation binding ${sessionId}`,
    observe: () => readCodexProviderSessionRefs(workbench),
    accept: (bindings) =>
      bindings.some(
        (sessionRef) => sessionRef.kind === 'codex-thread' && sessionRef.value === sessionId
      ),
    timeoutMs
  })
}

interface CodexProviderSessionRef {
  readonly kind: string
  readonly value: string
}
