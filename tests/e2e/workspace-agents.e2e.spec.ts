// @vitest-environment node

import type { Page } from 'playwright'

import {
  readFakeCodexCliReports,
  type FakeCodexCliFixture
} from '../fixtures/contexts/agent/fakeCodexCli'
import {
  electronLaunchTimeoutMs,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  selectBlankCanvasAction,
  teardownE2eScenario,
  waitForJsonFile,
  type E2eScenarioResources,
  type E2eWorkbench
} from '../support/e2eWorkbench'
import {
  asE2eTerminalInput,
  createE2ePrintCommand,
  waitForTerminalShellReady,
  writeTerminalCommand
} from '../support/e2eTerminal'
import { writeAgentTerminalInput } from '../support/e2eAgentRuntime'
import { panCanvasLeft } from '../support/e2eCanvasActions'
import { pollUntilState } from '../support/e2ePolling'
import {
  createCodexAgent,
  launchWorkspaceAgentsE2e,
  waitForAgentCount,
  waitForAgentCreationReady,
  waitForAgentTerminals
} from '../support/e2eWorkspaceAgents'
import { waitForTerminalDomText } from '../support/terminalSelectionE2e'
import {
  createdWorkbenchNodeZoomUpperBound,
  readCanvasNodeGap,
  setCanvasZoomToMaximum,
  waitForCreatedWorkbenchNodeResult
} from '../support/workbenchNodeCreationE2e'

describe('workspace Agents e2e', () => {
  let workbench: E2eWorkbench
  let fakeCodex: FakeCodexCliFixture
  let page: Page
  let resources: E2eScenarioResources

  beforeEach(async () => {
    resources = {}
    const scenario = await launchWorkspaceAgentsE2e(resources, 'cleancode-workspace-agents-e2e')
    workbench = scenario.workbench
    fakeCodex = scenario.fakeCodex
    page = scenario.page
  }, electronLaunchTimeoutMs)

  afterEach(async ({ task }) => {
    await teardownE2eScenario({
      resources,
      taskFailed: task.result?.state === 'fail',
      taskName: task.name
    })
  })

  it(
    'creates and removes Agent canvas nodes and persists the remaining set',
    { tags: 'smoke', timeout: electronScenarioTimeoutMs },
    async () => {
      await expectDesktopRuntime(page)
      await page.getByRole('button', { name: '添加项目' }).click()
      await waitForAgentCreationReady(page)
      await waitForAgentCount(page, 0)

      await createCodexAgent(page)
      await waitForAgentCount(page, 1)
      await waitForAgentTerminalSurfaces(page, 1)

      await page.getByRole('button', { name: '新建 Agent' }).click()
      await waitForAgentCount(page, 2)

      await page.getByRole('button', { name: 'Agent 2 更多操作' }).click()
      await page.getByRole('menuitem', { name: '移除' }).click()
      await waitForAgentCount(page, 1)

      const store = JSON.parse(
        await waitForJsonFile(workbench.appStateDirectory, 'agent-sessions.json')
      ) as { version: number; workspaces: Array<{ agents: unknown[] }> }
      expect(store.version).toBe(7)
      expect(store.workspaces[0]?.agents).toHaveLength(1)
    }
  )

  it(
    'animates terminal and Agent creation and removal with system reduced motion enabled',
    async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.getByRole('button', { name: '添加项目' }).click()
      await waitForAgentCreationReady(page)
      const terminal = '.terminal-node-anchor'
      const agent = '.agent-console-node'
      const terminalMarker = 'TERMINAL_EXIT_CONTENT'
      const motion = await page.evaluateHandle(
        ({ terminal, agent, terminalMarker, agentMarker }) => {
          const expectedRows = new Map<string, Element>()
          const failures = new Set<string>()
          const observed = new Set<string>()
          let frame = 0
          const sample = () => {
            for (const [kind, selector] of Object.entries({ terminal, agent })) {
              const shell = document.querySelector(selector)
              if (!shell) continue
              const rows = expectedRows.get(kind)
              if (rows) {
                const marker = kind === 'terminal' ? terminalMarker : agentMarker
                if (
                  shell.querySelector('.xterm-rows') !== rows ||
                  !rows.checkVisibility({ opacityProperty: true }) ||
                  !rows.textContent?.includes(marker)
                )
                  failures.add(kind + ': lost terminal output during removal')
              }
              if (!shell.checkVisibility()) continue
              const scale = new DOMMatrixReadOnly(getComputedStyle(shell).transform).a
              if (scale <= 0 || scale >= 1) continue
              for (const phase of ['create', 'delete']) {
                if (!shell.classList.contains('workbench-object-motion--' + phase)) continue
                observed.add(kind + '-' + phase)
                const host = shell.closest('.react-flow__node')!.getBoundingClientRect()
                const rect = shell.getBoundingClientRect()
                if (
                  Math.abs(rect.left + rect.width / 2 - host.left - host.width / 2) > 1 ||
                  Math.abs(rect.top + rect.height / 2 - host.top - host.height / 2) > 1
                )
                  failures.add(kind + '-' + phase + ': off center')
              }
            }
            frame = requestAnimationFrame(sample)
          }
          sample()
          return {
            watchRemoval: (kind: 'terminal' | 'agent') => {
              const selector = kind === 'terminal' ? terminal : agent
              const rows = document.querySelector(selector + ' .xterm-rows')
              if (!rows) throw new Error('Missing terminal rows for ' + kind)
              expectedRows.set(kind, rows)
            },
            stop: () => {
              cancelAnimationFrame(frame)
              return { phases: [...observed].sort(), failures: [...failures] }
            }
          }
        },
        { terminal, agent, terminalMarker, agentMarker: 'CC_E2E_CODEX_READY' }
      )
      try {
        await selectBlankCanvasAction(page, '新建终端')
        await waitForCreatedNodeActivation(page, '[data-terminal-block-id]', 'terminal')
        await waitForTerminalShellReady(page, 'Terminal 1')
        await writeTerminalCommand(
          page,
          'Terminal 1',
          asE2eTerminalInput(createE2ePrintCommand(terminalMarker))
        )
        await waitForTerminalDomText(page.locator('.terminal-viewport'), terminalMarker)
        await motion.evaluate((recorder) => recorder.watchRemoval('terminal'))
        await page.locator('.terminal-node__title').click({ button: 'right' })
        await page.getByRole('menuitem', { name: '移除终端' }).click()
        await page.locator(terminal).waitFor({ state: 'detached' })
        await createCodexAgent(page)
        await waitForCreatedNodeActivation(page, '[data-agent-console-node]', 'agent')
        await waitForAgentTerminals(page, 1)
        await waitForTerminalDomText(page.locator('.agent-terminal-viewport'), 'CC_E2E_CODEX_READY')
        await motion.evaluate((recorder) => recorder.watchRemoval('agent'))
        await page.getByRole('button', { name: 'Agent 1 更多操作' }).click()
        await page.getByRole('menuitem', { name: '移除' }).click()
        await page.locator(agent).waitFor({ state: 'detached' })
        expect(await motion.evaluate((recorder) => recorder.stop())).toEqual({
          phases: ['agent-create', 'agent-delete', 'terminal-create', 'terminal-delete'],
          failures: []
        })
      } finally {
        await motion.evaluate((recorder) => recorder.stop())
        await motion.dispose()
      }
    },
    electronScenarioTimeoutMs
  )

  it(
    'normalizes terminal and Agent creation into the same safe result from maximum zoom',
    async () => {
      await expectDesktopRuntime(page)
      await page.getByRole('button', { name: '添加项目' }).click()
      await waitForAgentCreationReady(page)
      await waitForAgentCount(page, 0)

      expect(await setCanvasZoomToMaximum(page, workbench.projectDirectory)).toBeCloseTo(1.6, 2)
      await selectBlankCanvasAction(page, '新建终端')
      const terminalSelector = '[data-terminal-block-id]'
      await page.locator(terminalSelector).first().waitFor()
      const terminalResult = await waitForCreatedWorkbenchNodeResult(page, terminalSelector)

      expect(terminalResult.zoom).toBeLessThanOrEqual(createdWorkbenchNodeZoomUpperBound)
      expect(Object.values(terminalResult.insets).every((inset) => inset >= -1)).toBe(true)
      await waitForCreatedNodeActivation(page, terminalSelector, 'terminal')

      expect(await setCanvasZoomToMaximum(page, workbench.projectDirectory)).toBeCloseTo(1.6, 2)
      await createCodexAgent(page)
      await waitForAgentCount(page, 1)
      const agentSelector = '[data-agent-console-node]'
      const agentResult = await waitForCreatedWorkbenchNodeResult(page, agentSelector)

      expect(agentResult.zoom).toBeLessThanOrEqual(createdWorkbenchNodeZoomUpperBound)
      expect(Object.values(agentResult.insets).every((inset) => inset >= -1)).toBe(true)
      expect(await readCanvasNodeGap(page, terminalSelector, agentSelector)).toBeGreaterThanOrEqual(
        63
      )
      await waitForCreatedNodeActivation(page, agentSelector, 'agent')
    },
    electronScenarioTimeoutMs
  )

  it(
    'keeps terminal color-query responses out of Codex input while its view is offscreen',
    async () => {
      await expectDesktopRuntime(page)
      await page.getByRole('button', { name: '添加项目' }).click()
      await createCodexAgent(page)
      await waitForAgentCount(page, 1)
      await waitForAgentTerminals(page, 1)
      const terminal = page.locator('.agent-terminal-viewport').first()
      await waitForTerminalDomText(terminal, 'CC_E2E_CODEX_READY')

      // Keep the view hidden for the whole query instead of racing a short animation.
      await panCanvasLeft(page)
      await page.waitForFunction(
        () =>
          document.querySelector<HTMLElement>('[data-agent-console-node]')?.dataset
            .terminalSurfacePriority === 'hidden'
      )
      await writeAgentTerminalInput(page, terminal, '/color-query\r')

      const reports = await pollUntilState({
        description: 'fake Codex color query to reach a terminal response state',
        observe: () => readFakeCodexCliReports(fakeCodex.reportPath),
        accept: (currentReports) =>
          currentReports.some(
            (report) =>
              report.kind === 'color-query-response' || report.kind === 'color-query-timeout'
          ),
        timeoutMs: 10_000
      })

      expect(reports.some((report) => report.kind === 'color-query-response')).toBe(true)
      expect(reports.some((report) => report.kind === 'color-query-timeout')).toBe(false)
      expect(reports.some((report) => report.kind === 'unexpected-color-response-input')).toBe(
        false
      )
      expect(
        await page
          .locator('[data-agent-console-node]')
          .getAttribute('data-terminal-surface-priority')
      ).toBe('hidden')
    },
    electronScenarioTimeoutMs
  )
})

async function waitForCreatedNodeActivation(
  page: Page,
  selector: string,
  kind: 'agent' | 'terminal'
): Promise<void> {
  await page.waitForFunction(
    ({ kind, selector }) => {
      const node = document.querySelector(selector)

      return kind === 'terminal'
        ? node?.classList.contains('terminal-node--selected') === true
        : node?.getAttribute('data-selection-state') === 'selected'
    },
    { kind, selector }
  )

  await page.waitForFunction(
    ({ kind, selector }) => {
      const node = document.querySelector(selector)
      const viewport = node?.querySelector<HTMLElement>(
        kind === 'terminal' ? '.terminal-viewport' : '.agent-terminal-viewport'
      )
      const sessionId =
        kind === 'terminal'
          ? node
              ?.querySelector<HTMLElement>('[data-terminal-output-tail="true"]')
              ?.getAttribute('data-terminal-session-id')
          : viewport?.getAttribute('data-agent-terminal-view-session-id')

      const input = viewport?.querySelector('.xterm-helper-textarea')

      return (
        Boolean(sessionId) &&
        viewport?.getAttribute('data-terminal-attached-session-id') === sessionId &&
        document.activeElement === input
      )
    },
    { kind, selector }
  )
}

async function waitForAgentTerminalSurfaces(page: Page, count: number): Promise<void> {
  await page.waitForFunction((expectedCount) => {
    const terminals = Array.from(document.querySelectorAll<HTMLElement>('.agent-terminal-viewport'))
    return (
      terminals.length === expectedCount &&
      terminals.every(
        (terminal) =>
          terminal.querySelector('.xterm-helper-textarea') &&
          terminal.dataset.agentTerminalSessionId &&
          (terminal.dataset.agentTerminalSourceTheme === 'light' ||
            terminal.dataset.agentTerminalSourceTheme === 'dark')
      )
    )
  }, count)
}
