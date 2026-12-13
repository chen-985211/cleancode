// @vitest-environment node

import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readFakeCodexCliReports } from '../fixtures/contexts/agent/fakeCodexCli'
import { agentCliReadyTimeoutMs, waitForAgentTerminalReady } from '../support/e2eAgentRuntime'
import { pollUntilState } from '../support/e2ePolling'
import { createCodexAgent, launchWorkspaceAgentsE2e } from '../support/e2eWorkspaceAgents'
import {
  electronLaunchTimeoutMs,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  teardownE2eScenario,
  type E2eScenarioResources
} from '../support/e2eWorkbench'
import { setElectronContentSize } from '../support/e2eWindow'
import { waitForCanvasViewportToSettle } from '../support/terminalSelectionE2e'
import { waitForCreatedWorkbenchNodeResult } from '../support/workbenchNodeCreationE2e'

const resources: E2eScenarioResources = {}
afterEach(async ({ task }) =>
  teardownE2eScenario({ resources, taskFailed: task.result?.state === 'fail', taskName: task.name })
)

it(
  'draws through native MCP, opens a workspace line and writes only a draft back to the drawing CLI',
  async () => {
    const { workbench, fakeCodex, page } = await launchWorkspaceAgentsE2e(resources, 'cc-diagram', {
      capturePrompt: true
    })
    const line = '  return write()'
    await writeFile(
      join(workbench.projectDirectory, 'store.ts'),
      ['// storage', 'export function saveDocument() {', line, '}'].join('\n')
    )
    await setElectronContentSize(resources.electronApp!, { width: 1440, height: 990 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expectDesktopRuntime(page)
    await page.getByRole('button', { name: '添加项目' }).click()
    await createCodexAgent(page)
    const terminal = await waitForAgentTerminalReady(page)
    const reports = () => readFakeCodexCliReports(fakeCodex.reportPath)
    const session = await pollUntilState({
      description: 'fake CLI attached',
      timeoutMs: agentCliReadyTimeoutMs,
      observe: async () => (await reports()).find((r) => r.kind === 'session')?.pid,
      accept: Boolean
    })
    const input = page.locator(
      '[data-agent-console-node="' + terminal.agentId + '"] .xterm-helper-textarea'
    )
    await input.focus()
    await page.keyboard.type('/diagram')
    await page.keyboard.press('Enter')
    const result = await pollUntilState({
      description: 'diagram tool completion',
      timeoutMs: agentCliReadyTimeoutMs,
      observe: async () =>
        (await reports()).find((r) => r.pid === session && r.kind.startsWith('diagram-'))?.kind,
      accept: Boolean
    })
    expect(result).toBe('diagram-created')
    const diagram = page.getByRole('region', { name: 'Storage path' })
    const save = diagram.getByRole('button', { name: /Save document/ })
    const title = diagram.getByRole('button', { name: '拖动图解「Storage path」' })
    // A new diagram recenters the canvas. Use the same settled point for both ends of the drag.
    await waitForCreatedWorkbenchNodeResult(page, '.canvas-diagram')
    await waitForCanvasViewportToSettle(page)
    await title.click({ trial: true })
    const viewport = page.locator('.react-flow__viewport')
    const readTransform = () => viewport.evaluate((el) => getComputedStyle(el).transform)
    const beforeDrag = await readTransform()
    const origin = (await save.boundingBox())!
    const waitForOffset = (dx: number, dy: number) =>
      pollUntilState({
        description: `diagram card to move to (${origin.x + dx}, ${origin.y + dy})`,
        observe: () => save.boundingBox(),
        accept: (rect) =>
          rect !== null &&
          Math.abs(rect.x - origin.x - dx) < 1 &&
          Math.abs(rect.y - origin.y - dy) < 1,
        timeoutMs: 5_000
      })
    const start = (await title.boundingBox())!
    const x = start.x + start.width / 2
    const y = start.y + start.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    try {
      await page.mouse.move(x + 46, y - 32, { steps: 6 })
    } finally {
      await page.mouse.up()
    }
    expect(await readTransform()).toBe(beforeDrag)
    await waitForOffset(46, -32)
    await title.press('Space')
    await title.press('ArrowRight')
    await waitForOffset(62, -32)
    await title.press('Escape')
    await waitForOffset(46, -32)
    await title.press('Enter')
    await title.press('ArrowDown')
    await title.press('Space')
    await waitForOffset(46, -16)
    await save.hover()
    const before = (await save.boundingBox())!
    const scale = await viewport.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)
    await page.mouse.wheel(0, -90)
    await page.waitForFunction(
      ({ width, scale }) =>
        new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')!).transform)
          .a > scale &&
        document.querySelector('.diagram-shape')!.getBoundingClientRect().width > width + 1,
      { width: before.width, scale }
    )
    await save.click()
    await diagram.getByRole('button', { name: /store.ts/ }).click()
    const source = page.getByRole('textbox', { name: '编辑 store.ts' })
    await source.waitFor()
    expect(
      await source.evaluate((editor: HTMLTextAreaElement) =>
        editor.value.slice(editor.selectionStart, editor.selectionEnd)
      )
    ).toBe('')
    const marked = page.locator('.workspace-file-line[data-source-line]')
    await marked.filter({ hasText: line.trim() }).waitFor()
    expect(await marked.count()).toBe(1)
    expect(await diagram.getByRole('button', { name: '追问' }).isVisible()).toBe(true)
    await page.getByRole('button', { name: '收起文件侧栏' }).click()
    await diagram.getByRole('button', { name: '追问' }).click()
    await diagram.getByRole('button', { name: '填入草稿' }).click()
    const received = await pollUntilState({
      description: 'author receives the selected source as editable input',
      timeoutMs: agentCliReadyTimeoutMs,
      observe: async () =>
        Buffer.concat(
          (await reports())
            .filter((r) => r.pid === session && r.kind === 'prompt-input')
            .map((r) => Buffer.from(r.inputBase64!, 'base64'))
        )
          .toString()
          .split('/diagram')
          .at(-1)!
          .trimStart(),
      accept: (text) => text.includes('saveDocument')
    })
    expect(received).toContain('Save document')
    expect(received).toContain('diagram-')
    expect(received).not.toMatch(/[\r\n]/)
    await page.screenshot({ path: join('test-results', 'canvas-diagram', 'desktop-draft.png') })
  },
  electronLaunchTimeoutMs + electronScenarioTimeoutMs
)
