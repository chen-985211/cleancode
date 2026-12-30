// @vitest-environment node

import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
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
  'previews and searches Codex paths and keeps logs anchored on project return',
  async () => {
    const { workbench, page } = await launchWorkspaceAgentsE2e(resources, 'cc-terminal-previews', {
      showFilePaths: true
    })
    await page.getByRole('button', { name: '添加项目' }).click()
    await writeFile(join(workbench.projectDirectory, 'home.ts'), '// home\nexport const home = 1')
    await mkdir(join(workbench.projectDirectory, 'test results'))
    await page.screenshot({ path: join(workbench.projectDirectory, 'test results', 'home.png') })
    // This isolated workspace has one Agent. Measure the line below its image in
    // terminal coordinates, so the entrance of the whole canvas does not count.
    const measure = await page.evaluateHandle(() => {
      const positions: number[] = []
      let frame: number
      let hidden = false
      const sample = () => {
        const screen = document.querySelector<HTMLElement>(
          '[data-agent-console-node] [data-terminal-content-ready="true"] .xterm-screen'
        )
        const row = Array.from(screen?.querySelectorAll('.xterm-rows > div') ?? []).find((line) =>
          line.textContent?.includes('./home.ts:2')
        )
        if (!screen || !row) {
          // The CLI can still be starting. Once text is visible, hiding it again is a failure.
          if (positions.length) hidden = true
          return
        }
        const rect = screen.getBoundingClientRect()
        positions.push(
          ((row.getBoundingClientRect().top - rect.top) * screen.clientHeight) / rect.height
        )
      }
      function tick() {
        sample()
        frame = requestAnimationFrame(tick)
      }
      return {
        start: () => {
          hidden = false
          positions.length = 0
          tick()
        },
        finish: async () => {
          await new Promise(requestAnimationFrame)
          cancelAnimationFrame(frame)
          sample()
          return { positions, hidden }
        }
      }
    })
    const checkPosition = async () => {
      const { positions, hidden } = await measure.evaluate((observer) => observer.finish())
      expect(hidden).toBe(false)
      expect(positions.length).toBeGreaterThan(1)
      expect(positions[0]).toBeGreaterThan(0)
      expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(0.5)
      return positions[0]!
    }
    await measure.evaluate((observer) => observer.start())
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
    const initialPosition = await checkPosition()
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

    for (const name of ['away', 'another']) {
      const away = join(workbench.projectDirectory, name)
      await mkdir(away)
      await resources.electronApp!.evaluate((_electron, path) => {
        process.env.CLEANCODE_TEST_PROJECT_DIRECTORY = path
      }, away)
      await page.getByRole('button', { name: '添加项目', exact: true }).click()
      await page.getByText(away, { exact: true }).and(page.locator('.status-path')).waitFor()
      await node.waitFor({ state: 'detached' })
      await measure.evaluate((observer) => observer.start())
      await page
        .getByRole('button', {
          name: basename(workbench.projectDirectory),
          exact: true
        })
        .click()
      await image.waitFor()
      expect(Math.abs((await checkPosition()) - initialPosition)).toBeLessThan(0.5)
    }
    await measure.dispose()
  },
  electronLaunchTimeoutMs + electronScenarioTimeoutMs
)
