// @vitest-environment node

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Page } from 'playwright'
import { readFakeCodexCliReports } from '../fixtures/contexts/agent/fakeCodexCli'
import { agentCliReadyTimeoutMs } from '../support/e2eAgentRuntime'
import { pollUntilState } from '../support/e2ePolling'
import { uxEnvironment, writeTimingReport } from '../support/uxMeasurements'
import { setElectronContentSize } from '../support/e2eWindow'
import { waitForCanvasViewportToSettle } from '../support/terminalSelectionE2e'
import {
  armTerminalWorkspaceMeasurement,
  readTerminalWorkspaceMeasurement
} from '../support/terminalWorkspacePresentationE2e'
import { execGit } from '../support/e2eGitProject'
import { selectProjectStyle } from '../support/e2eProjectSidebar'
import { selectEnglish, selectTheme } from '../support/e2eSettings'
import {
  createCodexAgent,
  launchWorkspaceAgentsE2e,
  waitForAgentTerminals
} from '../support/e2eWorkspaceAgents'
import {
  closeElectronApp,
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources
} from '../support/e2eWorkbench'

const longName = 'client-internationalization-and-language-deployment'

describe('sidebar project navigation', () => {
  let resources: E2eScenarioResources
  beforeEach(() => {
    resources = {}
  })
  afterEach(async ({ task }) => {
    await teardownE2eScenario({
      resources,
      taskFailed: task.result?.state === 'fail',
      taskName: task.name
    })
  })

  async function addProject(name: string, git = false) {
    const directory = join(resources.workbench!.projectDirectory, name)
    await mkdir(directory)
    if (git) {
      await execGit(directory, ['init', '--initial-branch=main'])
      await execGit(directory, [
        '-c',
        'user.name=Tester',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgSign=false',
        'commit',
        '--allow-empty',
        '-m',
        'initial'
      ])
    }
    await resources.electronApp!.evaluate((_electron, path) => {
      process.env.CLEANCODE_TEST_PROJECT_DIRECTORY = path
    }, directory)
    const page = resources.page!
    await page.getByRole('button', { name: '添加项目', exact: true }).click()
    await page
      .getByRole('button', { name: name + ' · 切换项目', exact: true, pressed: true })
      .waitFor()
    await page.getByText(directory, { exact: true }).and(page.locator('.status-path')).waitFor()
  }

  async function reopen() {
    const app = await launchApp(resources.workbench!)
    resources.electronApp = app
    const page = await app.firstWindow()
    resources.page = page
    await expectDesktopRuntime(page)
    return page
  }

  it(
    'wraps long labels and keeps pins and project styles through restart, without changing the current project',
    async () => {
      resources.workbench = await createE2eWorkbench('cleancode-project-sidebar')
      let page = await reopen()
      const style = page.getByRole('button', { name: '项目样式', exact: true })
      await style.click()
      await page.getByRole('menuitemradio', { name: '标签', checked: true }).press('Escape')
      await selectTheme(page, 'light')
      for (const name of ['cleancode', longName, 'cli', 'alma']) await addProject(name)
      await style.press('ArrowDown')
      const focused = page.locator(':focus')
      await page.getByRole('menuitemradio', { name: '标签', checked: true }).and(focused).waitFor()
      await page.keyboard.press('ArrowDown')
      await page
        .getByRole('menuitemradio', { name: '下拉框', checked: false })
        .and(focused)
        .waitFor()
      await page.keyboard.press('Tab')
      await page.getByRole('button', { name: '任务', exact: true }).and(focused).waitFor()
      const tabs = page.getByRole('group', { name: '项目标签' })
      const longTab = tabs.getByRole('button', { name: longName, exact: true })
      expect(
        await longTab.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientHeight > 30)
      ).toBe(true)
      const pin = tabs.getByRole('button', { name: 'cli', exact: true })
      await pin.click({ button: 'right' })
      await page.getByRole('menuitem', { name: '置顶', exact: true }).click()
      await tabs.locator('.project-switch__tab:first-child .sidebar-pin').waitFor()
      expect(await tabs.locator('.project-switch__tab:first-child').innerText()).toBe('cli')
      await tabs.locator('[aria-pressed="true"]', { hasText: 'alma' }).waitFor()
      await captureSidebar(page, 'tabs')
      await addProject('docs')
      const opened = await tabs.locator('.project-switch__name').allTextContents()
      expect([...opened].sort()).toEqual(['cli', 'cleancode', longName, 'alma', 'docs'].sort())
      await tabs.locator('[aria-pressed="true"]').click()
      const search = page.getByRole('searchbox', { name: '搜索项目' })
      await search.fill('CLEAN')
      await search.press('Enter')
      await tabs.locator('[aria-pressed="true"]', { hasText: 'cleancode' }).and(focused).waitFor()
      await selectProjectStyle(page, '下拉框')
      await page.getByRole('button', { name: /切换项目.*cleancode/ }).waitFor()
      expect(await page.getByRole('button', { name: '新建分支工作区' }).count()).toBe(0)
      await captureSidebar(page, 'dropdown')
      await closeElectronApp(resources.electronApp!)
      resources.electronApp = undefined
      resources.page = undefined
      page = await reopen()
      const picker = page.getByRole('button', { name: /切换项目.*cleancode/ })
      await picker.click()
      const projectPicker = page.getByRole('dialog', { name: '切换项目', exact: true })
      await projectPicker.getByText('已置顶').waitFor()
      expect(
        (await projectPicker.locator('.sidebar-popover__results button').allTextContents()).sort()
      ).toEqual([...opened].sort())
      expect(await projectPicker.getByRole('button').first().innerText()).toBe('cli')
      await projectPicker.getByRole('searchbox').press('Escape')
      await picker.and(page.locator(':focus')).waitFor()
      await picker.click({ button: 'right' })
      await page.getByRole('menuitem', { name: /从列表移除/ }).click()
      await page
        .getByRole('dialog', { name: /移除项目 cleancode/ })
        .getByRole('button', { name: '取消' })
        .click()
      await picker.and(page.locator(':focus')).waitFor()
      await selectProjectStyle(page, '树状')
      const tree = page.locator('#sidebar-projects .project-list')
      expect(
        await tree.locator('.project-card__select .project-card__name').allTextContents()
      ).toEqual(opened)
      await tree
        .getByRole('group', { name: '项目 cleancode', exact: true })
        .locator('[aria-current="page"]')
        .waitFor()
      expect(
        await tree
          .getByRole('group', { name: /^项目 / })
          .first()
          .getAttribute('aria-label')
      ).toBe('项目 cli')
      await page.getByRole('button', { name: '收起项目 cli', exact: true }).click()
      await page.getByRole('button', { name: '展开项目 cli', exact: true }).waitFor()
      await tree.getByRole('button', { name: 'cli', exact: true }).press('Shift+F10')
      await page.getByRole('menuitem', { name: '取消置顶' }).click()
      expect(await tree.locator('.sidebar-pin').count()).toBe(0)
      await selectTheme(page, 'dark')
      await selectEnglish(page)
      await page.getByRole('radio', { name: 'Projects', exact: true }).waitFor()
      await captureSidebar(page, 'tree-en-dark')
      await page.getByRole('radio', { name: 'Sessions', exact: true }).click()
      await page.getByRole('button', { name: 'View projects', exact: true }).click()
      await page.getByRole('button', { name: 'Add project', exact: true }).waitFor()
    },
    electronScenarioTimeoutMs
  )

  it(
    'forgets only the targeted pinned project and leaves its Git data and local files on disk',
    async () => {
      const fixture = await createE2eWorkbench('cleancode-sidebar-remove')
      resources.workbench = fixture
      let page = await reopen()
      await addProject('old', true)
      const target = join(fixture.projectDirectory, 'old')
      const marker = join(target, 'local.txt')
      await writeFile(marker, 'keep')
      const before = (await execGit(target, ['rev-parse', 'HEAD'])).stdout
      await addProject('current')
      const tab = page.getByRole('button', { name: 'old', exact: true })
      await tab.click({ button: 'right' })
      await page.getByRole('menuitem', { name: '置顶', exact: true }).click()
      await tab.locator('.sidebar-pin').waitFor()
      await tab.click({ button: 'right' })
      const remove = page.getByRole('menuitem', { name: '从列表移除…', exact: true })
      await remove.click()
      const dialog = page.getByRole('dialog', { name: '移除项目 old', exact: true })
      await dialog.getByRole('button', { name: '移除', exact: true }).click()
      await tab.waitFor({ state: 'detached' })
      await page.getByRole('button', { name: /current.*切换项目/, pressed: true }).waitFor()
      expect(await readFile(marker, 'utf8')).toBe('keep')
      expect((await execGit(target, ['rev-parse', 'HEAD'])).stdout).toBe(before)
      await closeElectronApp(resources.electronApp!)
      resources.electronApp = undefined
      resources.page = undefined
      page = await reopen()
      await page.getByRole('button', { name: /current.*切换项目/, pressed: true }).click()
      const picker = page.getByRole('dialog', { name: '切换项目', exact: true })
      await picker.getByRole('button', { name: 'current', exact: true }).waitFor()
      expect(await picker.getByRole('button').count()).toBe(1)
      expect(await picker.getByText('已置顶').count()).toBe(0)
    },
    electronScenarioTimeoutMs
  )

  it(
    'reopens the visible project if the final click fails after an intermediate selection',
    async () => {
      const fixture = await createE2eWorkbench('cleancode-sidebar-rollback')
      resources.workbench = fixture
      let page = await reopen()
      await addProject('unavailable')
      await addProject('intermediate')
      await addProject('visible')
      const directory = join(fixture.projectDirectory, 'visible')
      const expectVisible = async (windowPage: Page) => {
        await windowPage
          .getByRole('button', { name: /visible · 切换项目/, pressed: true })
          .waitFor()
        await windowPage
          .getByText(directory, { exact: true })
          .and(windowPage.locator('.status-path'))
          .waitFor()
      }

      // Simulate a stale tab. Both clicks must reach the renderer before the first IPC reply.
      const selections = await page.evaluate(
        async (projectDirectory) => {
          await window.cleancode!.removeProject({ projectDirectory })
          const selected = []
          for (const name of ['intermediate', 'unavailable']) {
            const tabs = document.querySelectorAll<HTMLButtonElement>('.project-switch__button')
            const tab = Array.from(tabs).find((button) => button.textContent?.trim() === name)
            if (!tab) throw new Error('Missing project tab: ' + name)
            tab.click()
            await Promise.resolve()
            selected.push(
              document
                .querySelector('.project-switch__button[aria-pressed="true"]')
                ?.textContent?.trim()
            )
          }
          return selected
        },
        join(fixture.projectDirectory, 'unavailable')
      )
      expect(selections).toEqual(['intermediate', 'unavailable'])
      await page.getByText('切换工作区失败', { exact: true }).first().waitFor()
      await expectVisible(page)
      await closeElectronApp(resources.electronApp!)
      resources.electronApp = undefined
      resources.page = undefined
      page = await reopen()
      await expectVisible(page)
    },
    electronScenarioTimeoutMs
  )

  it(
    'refreshes unbound branches changed outside an open project on a return visit',
    async () => {
      const fixture = await createE2eWorkbench('cleancode-sidebar-git-refresh')
      resources.workbench = fixture
      const page = await reopen()
      await addProject('one', true)
      await addProject('two', true)
      const directory = join(fixture.projectDirectory, 'one')
      await execGit(directory, ['branch', 'created-externally'])

      await page.getByRole('button', { name: 'one', exact: true }).click()
      await page.getByText(directory, { exact: true }).and(page.locator('.status-path')).waitFor()
      await page.getByRole('button', { name: '选择默认工作区分支 main' }).click()
      const dialog = page.getByRole('dialog', { name: '选择默认工作区分支' })
      await dialog.getByRole('button', { name: 'created-externally', exact: true }).waitFor()
      expect(await dialog.getByRole('button', { name: 'main', exact: true }).count()).toBe(1)
    },
    electronScenarioTimeoutMs
  )

  it(
    'keeps ten live views across four projects and recovers unsent input under memory pressure',
    async () => {
      const started = performance.now()
      const mark = (stage: string, count: number) => {
        if (process.env.CI) {
          console.info('Terminal rotation', {
            stage,
            count,
            elapsedMs: Math.round(performance.now() - started)
          })
        }
      }
      const { page, fakeCodex } = await launchWorkspaceAgentsE2e(
        resources,
        'cleancode-sidebar-cycle',
        {
          capturePrompt: true
        }
      )
      page.setDefaultTimeout(agentCliReadyTimeoutMs)
      const viewport = { width: 1580, height: 930 }
      await setElectronContentSize(resources.electronApp!, viewport)
      // On Windows the native size can change before Chromium has painted the
      // resized workbench. Wait for the renderer before installing the test signal.
      await page.getByRole('button', { name: '添加项目', exact: true }).waitFor()
      await page.waitForFunction(
        ({ width, height }) => innerWidth >= width && innerHeight >= height,
        viewport
      )
      const initialSample = await page.evaluateHandle(() => {
        const sample = { received: false }
        const unsubscribe = window.cleancode!.onMemoryPressure(({ level, memoryGiB }) => {
          if (level !== 'normal' || memoryGiB !== 16) return
          sample.received = true
          unsubscribe()
        })
        return sample
      })
      // Only override the pressure signal in this isolated window. All PTYs, views and
      // lease handoffs are real. The host running the suite may itself be low on memory.
      const pressure = await resources.electronApp!.evaluateHandle(({ BrowserWindow }) => {
        const contents = BrowserWindow.getAllWindows()[0]!.webContents
        const send = contents.send.bind(contents)
        const channel = 'cleancode:memory-pressure'
        let level = 'normal'
        const publish = () => send(channel, { level, memoryGiB: 16 })
        contents.send = (name, ...args) => (name === channel ? publish() : send(name, ...args))
        publish()
        return (value: string) => {
          level = value
          publish()
        }
      })
      await page.waitForFunction((sample) => sample.received, initialSample)
      await initialSample.dispose()
      const originals = await page.evaluateHandle(() => new WeakMap<Element, string>())
      const consoles = page.locator('.agent-terminal-viewport')
      const ready = async (count: number) => {
        await waitForAgentTerminals(page, count)
        await page.waitForFunction((expected) => {
          const nodes = document.querySelectorAll(
            '[data-terminal-content-ready="true"].agent-terminal-viewport'
          )
          return nodes.length === expected
        }, count)
        return consoles.evaluateAll(
          (nodes, seen) =>
            nodes.map((element) => {
              const terminal = element as HTMLElement
              const textarea = terminal.querySelector('textarea')!
              const session = terminal.dataset.agentTerminalSessionId!
              const reused = seen.has(textarea)
              if (reused && seen.get(textarea) !== session)
                throw new Error('Terminal view changed sessions')
              seen.set(textarea, session)
              return {
                session,
                pid: terminal.dataset.agentTerminalProcessId,
                reused
              }
            }),
          originals
        )
      }
      const projects = [
        ['alpha', 3],
        ['beta', 3],
        ['gamma', 2],
        ['delta', 2]
      ] as const
      const identities = new Map<string, { name: string; pid: string }>()
      const reports = () => readFakeCodexCliReports(fakeCodex.reportPath)
      const pending = new Map<string, string>()
      const probe = '/color-query'
      for (const [name, count] of projects) {
        await addProject(name, true)
        for (let n = 1; n <= count; n++) {
          await createCodexAgent(page)
          await waitForAgentTerminals(page, n)
          await pressure.evaluate((set) => set('normal'))
          await page.locator('.agent-create-menu').waitFor({ state: 'detached' })
        }
        await page.getByRole('button', { name: '适应画布', exact: true }).click()
        await waitForCanvasViewportToSettle(page)
        const terminals = await ready(count)
        for (const terminal of terminals) {
          identities.set(terminal.session, { name, pid: terminal.pid! })
        }
        mark('ready', identities.size)
        if (name === 'alpha') {
          await pollUntilState({
            description: 'the first project accepts unsent drafts',
            timeoutMs: agentCliReadyTimeoutMs,
            observe: async () => (await reports()).filter((r) => r.kind === 'session').length,
            accept: (total) => total === count
          })
          // Only the original process can complete its distinct, unfinished command.
          for (const [index, terminal] of terminals.entries()) {
            const split = 4 + index
            await consoles.nth(index).locator('.xterm-helper-textarea').focus()
            await page.keyboard.type(probe.slice(0, split))
            pending.set(terminal.session, probe.slice(split))
          }
        }
      }
      expect(identities.size).toBe(10)
      await pollUntilState({
        description: 'all ten local Agent processes are listening',
        timeoutMs: agentCliReadyTimeoutMs,
        observe: async () => (await reports()).filter((r) => r.kind === 'session').length,
        accept: (count) => count === 10
      })
      const parkedSelector = 'body > [inert] .xterm-helper-textarea'
      const parked = page.locator(parkedSelector)
      const usage = () =>
        resources.electronApp!.evaluate(({ app, BrowserWindow }) => {
          const pid = BrowserWindow.getAllWindows()[0]!.webContents.getOSProcessId()
          const metrics = app.getAppMetrics()
          const renderer = metrics.find((entry) => entry.pid === pid)!
          return {
            rendererCpuPercent: renderer.cpu.percentCPUUsage,
            rendererWorkingSetKiB: renderer.memory.workingSetSize,
            gpuProcessWorkingSetKiB: metrics.find((entry) => entry.type === 'GPU')?.memory
              .workingSetSize
          }
        })
      const visit = async ([name, count]: (typeof projects)[number], expectReuse: boolean) => {
        const tab = page.locator('.project-switch__button', { hasText: name })
        const directory = join(resources.workbench!.projectDirectory, name)
        const targets = [...identities]
          .filter(([, owner]) => owner.name === name)
          .map(([sessionId]) => ({ kind: 'agent' as const, sessionId }))
        expect(targets).toHaveLength(count)
        await armTerminalWorkspaceMeasurement(tab, targets, directory)
        await tab.click()
        await page.getByText(directory, { exact: true }).and(page.locator('.status-path')).waitFor()
        const terminals = await ready(count)
        for (const { session, pid, reused } of terminals) {
          expect(identities.get(session)).toEqual({ name, pid })
          expect(reused).toBe(expectReuse)
        }
        const sample = await readTerminalWorkspaceMeasurement(page)
        expect(sample.blankFrames, JSON.stringify(sample.blankReasons)).toBe(0)
        expect(sample.feedbackMs).toBeGreaterThanOrEqual(0)
        expect(sample.latencyMs).toBeGreaterThanOrEqual(sample.feedbackMs)
        expect(sample.sampledFrames).toBe(20)
        const { feedbackMs, latencyMs: readyMs, handoffFrames, sampledFrames, blankFrames } = sample
        return {
          terminals,
          timing: { name, feedbackMs, readyMs, handoffFrames, sampledFrames, blankFrames }
        }
      }
      // Opening projects to populate them is not a warm return. Exercise each return once first.
      for (const project of projects) await visit(project, true)
      const environment = {
        ...(await uxEnvironment(resources.electronApp!)),
        projects,
        warmupRounds: 1
      }
      const rounds = [await usage()]
      const samples = []
      for (let round = 0; round < 5; round++) {
        for (const project of projects) samples.push((await visit(project, true)).timing)
        rounds.push(await usage())
      }
      mark('reused', identities.size)

      const recoveries = []
      for (let trial = 0; trial < 3; trial++) {
        if (trial > 0) {
          // Restore the healthy signal and refill the same working set before the next trial.
          await pressure.evaluate((set) => {
            for (let i = 0; i < 3; i++) set('normal')
          })
          for (const project of projects.slice(1)) await visit(project, false)
        }
        const parkedBeforePressure = await parked.count()
        expect(parkedBeforePressure).toBe(8)
        // Both timestamps are on the renderer clock. Exclude Playwright's IPC and polling.
        const timer = await page.evaluateHandle((selector) => {
          const sample = { elapsedMs: -1 }
          const unsubscribe = window.cleancode!.onMemoryPressure(({ level }) => {
            if (level !== 'critical') return
            const start = performance.now()
            unsubscribe()
            const observer = new MutationObserver(check)
            function check() {
              if (document.querySelector(selector)) return
              sample.elapsedMs = performance.now() - start
              observer.disconnect()
            }
            observer.observe(document.body, { childList: true, subtree: true })
            check()
          })
          return sample
        }, parkedSelector)
        await pressure.evaluate((set) => set('critical'))
        await page.waitForFunction((sample) => sample.elapsedMs >= 0, timer)
        const { elapsedMs: evictionMs } = await timer.jsonValue()
        await timer.dispose()
        const parkedAfterPressure = await parked.count()
        expect(parkedAfterPressure).toBe(0)
        const foreground = await ready(2)
        mark('foreground after eviction', foreground.length)
        for (const { session, pid, reused } of foreground) {
          expect(reused).toBe(true)
          expect(identities.get(session)).toEqual({ name: 'delta', pid })
        }
        const { terminals: restored, timing } = await visit(projects[0], false)
        mark('restored', restored.length)
        const index = restored.findIndex(({ session }) => pending.has(session))
        expect(index).toBeGreaterThanOrEqual(0)
        const session = restored[index]!.session
        await consoles.nth(index).locator('.xterm-helper-textarea').focus()
        await page.keyboard.type(pending.get(session)!)
        await page.keyboard.press('Enter')
        await pollUntilState({
          description: 'the rebuilt terminal completes its draft from before eviction',
          timeoutMs: agentCliReadyTimeoutMs,
          observe: async () => {
            const current = await reports()
            if (current.some((r) => r.kind === 'color-query-timeout')) {
              throw new Error(
                'The original CLI accepted the draft but its color response timed out.'
              )
            }
            return current.filter(
              (r) => r.kind === 'color-query-response' && basename(r.cwd) === 'alpha'
            )
          },
          accept: (responses) => responses.length === trial + 1
        })
        pending.delete(session)
        recoveries.push({ evictionMs, parkedBeforePressure, parkedAfterPressure, ...timing })
      }
      await pressure.dispose()
      const final = await reports()
      expect(final.filter((report) => report.kind === 'session')).toHaveLength(10)
      const responses = final.filter((r) => r.kind === 'color-query-response')
      expect(responses).toHaveLength(3)
      expect(new Set(responses.map((r) => r.pid)).size).toBe(3)
      mark('drafts completed', recoveries.length)
      const otherInputs = final.filter(
        (r) => r.kind === 'prompt-input' && basename(r.cwd) !== 'alpha'
      )
      expect(
        Buffer.concat(otherInputs.map((r) => Buffer.from(r.inputBase64!, 'base64'))).toString()
      ).not.toContain('query')
      await originals.dispose()
      expect(samples).toHaveLength(20)
      const summary = await writeTimingReport(
        'project-sidebar/rotation.json',
        environment,
        {
          feedbackMs: samples.map((s) => s.feedbackMs),
          readyMs: samples.map((s) => s.readyMs),
          evictionMs: recoveries.map((s) => s.evictionMs),
          recoveryFeedbackMs: recoveries.map((s) => s.feedbackMs),
          recoveryMs: recoveries.map((s) => s.readyMs)
        },
        { samples, rounds, recoveries }
      )
      console.info('Project rotation', summary)
    },
    // Four Git repositories and ten serial native CLI launches precede the
    // measured handoff. Bound individual waits independently of the scenario.
    process.platform === 'win32' ? electronScenarioTimeoutMs * 3 : electronScenarioTimeoutMs * 2
  )

  it(
    'opens the right Agent across projects even when names match, then returns to its canvas',
    async () => {
      const { page } = await launchWorkspaceAgentsE2e(resources, 'cleancode-sidebar-agents')
      const createInProject = async (project: string) => {
        await addProject(project, true)
        await createCodexAgent(page)
        await waitForAgentTerminals(page, 1)
        return page.locator('[data-agent-console-node]').getAttribute('data-agent-console-node')
      }
      const first = await createInProject('cleancode')
      const second = await createInProject('cli')
      expect(first).toBeTruthy()
      expect(second).not.toBe(first)
      await page.getByRole('radio', { name: '会话', exact: true }).click()
      const history = page.getByRole('region', { name: '会话', exact: true })
      const positions = () =>
        history
          .locator('.sidebar-session')
          .evaluateAll((rows) =>
            rows.map((row) => [row.getAttribute('aria-label'), row.getBoundingClientRect().top])
          )
      const initial = await positions()
      expect(initial).toHaveLength(2)
      for (const [name, id] of [
        ['cleancode', first],
        ['cli', second],
        ['cleancode', first]
      ] as const) {
        const target = history.getByRole('button', { name: new RegExp(name + ' /') })
        await target.click()
        await page
          .locator(`[data-agent-console-node="${id}"][data-selection-state="selected"]`)
          .waitFor()
        await target.and(page.locator('[aria-current="true"]')).waitFor()
        expect(await positions()).toEqual(initial)
        expect(await page.getByRole('button', { name: '切换项目 · ' + name }).isVisible()).toBe(
          true
        )
      }
      await captureSidebar(page, 'sessions')
      await page.getByRole('radio', { name: '项目', exact: true }).click()
      await page.locator('#sidebar-sessions').waitFor({ state: 'hidden' })
      await page
        .locator('.project-switch__button[aria-pressed="true"]', { hasText: 'cleancode' })
        .waitFor()
      await page.locator('.workspace-sessions [aria-current="true"]').waitFor()
      const project = page.getByRole('group', { name: '项目 cleancode', exact: true })
      const activeAgent = page.locator(
        `[data-agent-console-node="${first}"][data-selection-state="selected"]`
      )
      for (const [style, shot] of [
        ['标签', 'tabs'],
        ['下拉框', 'dropdown'],
        ['树状', 'tree']
      ] as const) {
        if (style !== '标签') await selectProjectStyle(page, style)
        if (style === '树状') {
          await project.getByRole('button', { name: /展开会话.*main/ }).click()
          await activeAgent.waitFor()
        }
        const toggle = project.getByRole('button', { name: /收起会话.*main/ })
        const provider = project.locator('.sidebar-session .agent-provider-icon')
        await provider.waitFor()
        const indent = await project.evaluate((element) => {
          const left = (selector: string) =>
            element.querySelector(selector)!.getBoundingClientRect().x
          return left('.sidebar-session .agent-provider-icon') - left('.workspace-row__name')
        })
        expect(indent).toBeGreaterThanOrEqual(-1)
        await captureSidebar(page, 'project-' + shot)
        await toggle.click()
        await provider.waitFor({ state: 'hidden' })
        await activeAgent.waitFor()
        await project.getByRole('button', { name: /展开会话.*main/ }).press('Space')
        await provider.waitFor()
      }
      const other = page.getByRole('group', { name: '项目 cli', exact: true })
      await other.getByRole('button', { name: 'cli', exact: true }).click()
      await other.getByRole('button', { name: 'cli', exact: true, expanded: false }).waitFor()
      await other
        .locator('.project-card__disclosure[aria-hidden="true"][inert]')
        .waitFor({ state: 'hidden' })
      await activeAgent.waitFor()
      await other.getByRole('button', { name: 'cli', exact: true }).click()
      await other.getByRole('button', { name: /展开会话.*main/ }).click()
      await other.locator('.sidebar-session').click()
      await page
        .locator(`[data-agent-console-node="${second}"][data-selection-state="selected"]`)
        .waitFor()
      await project.locator('.sidebar-session').click()
      await activeAgent.waitFor()
      await page
        .getByRole('group', { name: '项目 cleancode', exact: true })
        .getByRole('button', { name: '切换到默认工作区 main' })
        .click()
      await page
        .locator(`[data-agent-console-node="${first}"][data-selection-state="unselected"]`)
        .waitFor()
      expect(await page.locator('.sidebar-session[aria-current="true"]').count()).toBe(0)
    },
    electronScenarioTimeoutMs
  )
})

async function captureSidebar(page: Page, name: string) {
  await page.mouse.move(650, 410)
  await page.locator('.sidebar-popover').waitFor({ state: 'detached' })
  await page.locator('.project-sidebar-column').screenshot({
    path: 'test-results/project-sidebar/' + name + '.png',
    scale: 'css'
  })
}
