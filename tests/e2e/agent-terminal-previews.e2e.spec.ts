// @vitest-environment node

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { waitForAgentTerminalReady } from '../support/e2eAgentRuntime'
import { createCodexAgent, launchWorkspaceAgentsE2e } from '../support/e2eWorkspaceAgents'
import {
  electronLaunchTimeoutMs,
  electronScenarioTimeoutMs,
  teardownE2eScenario,
  type E2eScenarioResources
} from '../support/e2eWorkbench'
import { waitForCanvasViewportToSettle } from '../support/terminalSelectionE2e'

const resources: E2eScenarioResources = {}
afterEach(async ({ task }) =>
  teardownE2eScenario({ resources, taskFailed: task.result?.state === 'fail', taskName: task.name })
)

// Only the assembled app crosses the Agent PTY, Run view authorization and
// sandboxed preload to decode real workspace bytes in the same console.
it(
  'previews and searches workspace paths printed by the active Codex CLI',
  async () => {
    const { workbench, page } = await launchWorkspaceAgentsE2e(resources, 'cc-terminal-previews', {
      showFilePaths: true
    })
    await page.getByRole('button', { name: '添加项目' }).click()
    await writeFile(join(workbench.projectDirectory, 'home.ts'), '// home\nexport const home = 1')
    await mkdir(join(workbench.projectDirectory, 'test results'))
    await page.screenshot({ path: join(workbench.projectDirectory, 'test results', 'home.png') })
    await createCodexAgent(page)
    const { agentId } = await waitForAgentTerminalReady(page)
    const node = page.locator('[data-agent-console-node="' + agentId + '"]')
    const image = node.locator('.terminal-inline-image img')
    await image.waitFor({ timeout: 10000 })
    await waitForCanvasViewportToSettle(page)
    expect(await image.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(1)
    const label = node.locator('.xterm-rows > div').filter({ hasText: 'Viewed image home.png' })
    const labelBounds = (await label.boundingBox())!
    await page.mouse.move(labelBounds.x + 135, labelBounds.y + labelBounds.height / 2)
    const preview = node.locator('.terminal-image-preview img')
    await preview.waitFor({ timeout: 5000 })
    expect(await preview.getAttribute('src')).toBe(await image.getAttribute('src'))
    await node.screenshot({
      path: join('test-results', 'terminal-previews', 'codex-image-hover.png')
    })
    await page.mouse.move(10, 10)
    await preview.waitFor({ state: 'hidden' })
    await image.click()
    await node.locator('dialog img').waitFor({ timeout: 5000 })
    await page.keyboard.press('Escape')
    await node.locator('dialog').waitFor({ state: 'hidden' })
    const path = node.locator('.xterm-rows > div').filter({ hasText: './home.ts:2' })
    const bounds = (await path.boundingBox())!
    const thumbnail = (await image.boundingBox())!
    expect(bounds.y).toBeGreaterThanOrEqual(thumbnail.y + thumbnail.height)
    await page.mouse.move(bounds.x + 12, bounds.y + bounds.height / 2)
    const code = node.locator('.terminal-code-preview [data-current]')
    await code.waitFor({ timeout: 5000 })
    expect(await code.textContent()).toContain('export const home = 1')
    // When there is room below a short preview, keep the screenshot above it visible.
    expect((await code.boundingBox())!.y).toBeGreaterThan(thumbnail.y + thumbnail.height)
    await node.screenshot({ path: join('test-results', 'terminal-previews', 'codex-hover.png') })
    await page.keyboard.press('Escape')
    await code.waitFor({ state: 'hidden' })
    const terminal = node.locator('textarea.xterm-helper-textarea')
    await terminal.focus()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f')
    const search = node.getByRole('searchbox')
    await search.fill('home')
    await node
      .locator('.terminal-search__results')
      .filter({ hasText: /[12] \/ 2/u })
      .waitFor()
    await node.screenshot({ path: join('test-results', 'terminal-previews', 'codex.png') })
    await search.press('Escape')
    expect(await terminal.evaluate((el) => document.activeElement === el)).toBe(true)
  },
  electronLaunchTimeoutMs + electronScenarioTimeoutMs
)
