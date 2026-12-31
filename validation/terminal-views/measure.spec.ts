// @vitest-environment node
import { appendFile, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { arch, cpus, release } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, type Page, type JSHandle } from 'playwright'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MemoryPressure } from '../../src/platform/ipc/memoryPressure'
import { execGit } from '../../tests/support/e2eGitProject'
import { assertPrebuiltE2eApplication } from '../../tests/support/e2eGlobalSetup'
import { readElectronAppPath, setElectronContentSize } from '../../tests/support/e2eWindow'
import { teardownE2eScenario, type E2eScenarioResources } from '../../tests/support/e2eWorkbench'
import {
  createCodexAgent,
  launchWorkspaceAgentsE2e,
  waitForAgentTerminals
} from '../../tests/support/e2eWorkspaceAgents'
import { waitForCanvasViewportToSettle } from '../../tests/support/terminalSelectionE2e'

const fixtures = {
  four: [3, 3, 2, 2],
  eight: [1, 1, 1, 1, 1, 1, 1, 1],
  many: [5, 2, 4, 4, 1],
  light: [1, 1, 1, 1]
}
const samplesPerCase = 40
const directory = 'test-results/terminal-view-metrics'
const baseline = join(process.env.RUNNER_TEMP || 'test-results', 'baseline')
const revisions = { before: baseline, after: process.cwd() }
type Revision = keyof typeof revisions
type Target = {
  name: string
  path: string
  ids: { id: string; pid: string; session: string }[]
}

async function prepareProject(
  resources: E2eScenarioResources,
  name: string,
  count: number,
  pin: boolean,
  seen: JSHandle<WeakMap<Element, string>>
): Promise<Target> {
  const page = resources.page!
  const path = join(resources.workbench!.projectDirectory, name)
  await mkdir(path)
  await execGit(path, ['init', '--initial-branch=main'])
  await execGit(path, [
    '-c',
    'user.name=E2E',
    '-c',
    'user.email=test@example.com',
    '-c',
    'commit.gpgSign=false',
    'commit',
    '--allow-empty',
    '-m',
    'initial'
  ])
  await resources.electronApp!.evaluate((_, dir) => {
    process.env.CLEANCODE_TEST_PROJECT_DIRECTORY = dir
  }, path)
  await page.getByRole('button', { name: '添加项目', exact: true }).click()
  await page.getByText(path, { exact: true }).and(page.locator('.status-path')).waitFor()
  if (pin) {
    const tab = page.locator('.project-switch__button', { hasText: name })
    await tab.click({ button: 'right' })
    await page.getByRole('menuitem', { name: '置顶', exact: true }).click()
    await tab.locator('.sidebar-pin').waitFor()
  }
  for (let i = 1; i <= count; i++) {
    await createCodexAgent(page)
    await waitForAgentTerminals(page, i)
    await page.locator('.agent-create-menu').waitFor({ state: 'detached' })
  }
  if (count > 1) {
    await page.getByRole('button', { name: '适应画布', exact: true }).click()
    await waitForCanvasViewportToSettle(page)
  }
  await page.waitForFunction(
    (n) =>
      document.querySelectorAll('.agent-terminal-viewport[data-terminal-content-ready=true]')
        .length === n,
    count
  )
  const ids = await page.locator('[data-agent-console-node]').evaluateAll(
    (nodes, views) =>
      nodes.map((node) => {
        const term = node.querySelector<HTMLElement>('.agent-terminal-viewport')!
        const id = node.getAttribute('data-agent-console-node')
        const { agentTerminalProcessId: pid, agentTerminalSessionId: session } = term.dataset
        const input = term.querySelector('.xterm-helper-textarea')
        if (!input || !id || !pid || !session) throw Error('Missing interactive Agent')
        views.set(input, session)
        return { id, pid, session }
      }),
    seen
  )
  expect(ids).toHaveLength(count)
  expect(new Set(ids.map(({ session }) => session)).size).toBe(count)
  return { name, path, ids }
}

async function measureSwitch(page: Page, target: Target, seen: JSHandle<WeakMap<Element, string>>) {
  const tab = page.locator('.project-switch__button', { hasText: target.name })
  await page.waitForFunction(
    () => !document.querySelector('.project-switch__button[aria-busy=true]')
  )
  await page.evaluate(async () => {
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished)
    )
  })
  const pending = await tab.evaluateHandle(
    (button, { t, views }) => {
      type Sample = {
        feedback: number
        ready: number
        readyFrame: number
        expected: number
        reused: number
      }
      const wait = new Promise<Sample>((resolve, reject) => {
        button.addEventListener(
          'click',
          () => {
            const start = performance.now()
            let feedback: number | undefined
            let ready: number | undefined
            const check = () => {
              const elapsed = performance.now() - start
              const selected = button.matches('[aria-pressed=true]')
              if (selected || button.matches('[aria-busy=true],[data-pending=true]'))
                feedback ??= elapsed
              if (
                !selected ||
                document.querySelector('.status-path')?.textContent?.trim() !== t.path
              )
                return
              const nodes = new Map(
                [...document.querySelectorAll('[data-agent-console-node]')].map((el) => [
                  el.getAttribute('data-agent-console-node'),
                  el
                ])
              )
              if (nodes.size !== t.ids.length) return
              const inputs: Element[] = []
              for (const { id, pid, session } of t.ids) {
                const term = nodes.get(id)?.querySelector<HTMLElement>('.agent-terminal-viewport')
                const input = term?.querySelector('.xterm-helper-textarea')
                if (
                  !term ||
                  !input ||
                  term.dataset.agentTerminalProcessId !== pid ||
                  term.dataset.agentTerminalSessionId !== session ||
                  term.dataset.terminalContentReady !== 'true'
                )
                  return
                inputs.push(input)
              }
              ready ??= elapsed
              return inputs
            }
            const watcher = new MutationObserver(() => {
              check()
            })
            watcher.observe(document.body, {
              attributes: true,
              childList: true,
              characterData: true,
              subtree: true
            })
            const deadline = setTimeout(() => {
              watcher.disconnect()
              cancelAnimationFrame(frame)
              reject(Error('Did not restore all PTYs and their inputs in ' + t.name))
            }, 15_000)
            function tick() {
              const inputs = check()
              if (!inputs) {
                frame = requestAnimationFrame(tick)
                return
              }
              watcher.disconnect()
              clearTimeout(deadline)
              const reused = inputs.filter((node, i) => views.get(node) === t.ids[i].session).length
              inputs.forEach((node, i) => views.set(node, t.ids[i].session))
              resolve({
                feedback: feedback!,
                ready: ready!,
                readyFrame: performance.now() - start,
                reused,
                expected: inputs.length
              })
            }
            let frame = requestAnimationFrame(tick)
          },
          { capture: true, once: true }
        )
      })
      return { wait }
    },
    { t: target, views: seen }
  )
  try {
    await tab.click()
    return await pending.evaluate((state) => state.wait)
  } finally {
    await pending.dispose()
  }
}

const orders: Revision[][] = [
  ['before', 'after'],
  ['after', 'before']
]
for (const [index, [fixture, counts]] of Object.entries(fixtures).entries()) {
  describe(fixture, () => {
    let resources: E2eScenarioResources = {}
    afterEach(async ({ task }) => {
      vi.restoreAllMocks()
      await teardownE2eScenario({
        resources,
        taskFailed: task.result?.state === 'fail',
        taskName: task.name
      })
    })
    // Alternate the order across cases and give each run a fresh app and isolated repos.
    for (const revision of orders[index % orders.length]) {
      it(
        revision,
        async () => {
          resources = {}
          const root = revisions[revision]
          await assertPrebuiltE2eApplication(root)
          const launch = electron.launch.bind(electron)
          vi.spyOn(electron, 'launch').mockImplementationOnce((opts) =>
            launch({ ...opts, cwd: root })
          )
          const { page, fakeCodex } = await launchWorkspaceAgentsE2e(
            resources,
            'cc-terminal-switch'
          )
          vi.restoreAllMocks()
          const app = resources.electronApp!
          const actual = await readElectronAppPath(app)
          expect(await realpath(actual)).toBe(await realpath(root))
          await setElectronContentSize(app, { width: 1580, height: 930 })
          const metadata = await app.evaluate(({ BrowserWindow, screen }) => {
            const win = BrowserWindow.getAllWindows()[0]!
            const { displayFrequency, scaleFactor } = screen.getDisplayMatching(win.getBounds())
            return {
              displayFrequency,
              scaleFactor,
              screen: win.getContentSize(),
              electron: process.versions.electron
            }
          })
          const signals = await page.evaluateHandle(() => {
            const events: MemoryPressure[] = []
            window.cleancode?.onMemoryPressure?.((s) => events.push(s))
            return events
          })
          const seen = await page.evaluateHandle(() => new WeakMap<Element, string>())
          // Change only the disposable CLI fixture. Produce a real PTY scrollback once per process.
          const path =
            process.platform === 'win32'
              ? join(fakeCodex.binDirectory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
              : join(fakeCodex.binDirectory, '..', 'codex.mjs')
          const cli = await readFile(path, 'utf8')
          const draw = 'process.stdout.write(output)'
          expect(cli.split(draw)).toHaveLength(2)
          const history =
            'if (!draw.history) { draw.history = true; process.stdout.write("0123456789 some local text for terminal history\\r\\n".repeat(2000)) }'
          await writeFile(path, cli.replace(draw, history + '\n  ' + draw))

          const names = ['ash', 'bay', 'elm', 'fir', 'ivy', 'oak', 'pine', 'yew']
          const targets: Target[] = []
          for (const [i, count] of counts.entries())
            targets.push(await prepareProject(resources, names[i], count, counts.length > 4, seen))
          // Exclude one full warm rotation, with no foreground or renderer overrides.
          type Reading = Awaited<ReturnType<typeof measureSwitch>> & {
            target: string
            rendererMiB: number
            appMiB: number
          }
          const samples: Reading[] = []
          for (let i = 0; i < samplesPerCase + targets.length; i++) {
            const target = targets[i % targets.length]
            const timing = await measureSwitch(page, target, seen)
            if (i < targets.length) continue
            const memory = await app.evaluate(({ app, BrowserWindow }) => {
              const processes = app.getAppMetrics()
              const pid = BrowserWindow.getAllWindows()[0]!.webContents.getOSProcessId()
              const renderer = processes.find((p) => p.pid === pid)
              if (!renderer) throw Error('Missing renderer metrics')
              return {
                rendererMiB: renderer.memory.workingSetSize / 1024,
                appMiB: processes.reduce((sum, p) => sum + p.memory.workingSetSize / 1024, 0)
              }
            })
            samples.push({ target: target.name, ...timing, ...memory })
          }
          const observations = await signals.jsonValue()
          const summarize = (
            key: 'ready' | 'feedback' | 'readyFrame' | 'appMiB' | 'rendererMiB'
          ) => {
            const sorted = samples.map((s) => s[key]).sort((a, b) => a - b)
            const quantile = (q: number) => sorted[Math.ceil(q * sorted.length) - 1]
            return {
              mean: sorted.reduce((a, b) => a + b, 0) / sorted.length,
              p50: quantile(0.5),
              p95: quantile(0.95),
              peak: sorted.at(-1)
            }
          }
          const metrics = {
            feedback: summarize('feedback'),
            ready: summarize('ready'),
            frame: summarize('readyFrame'),
            app: summarize('appMiB'),
            renderer: summarize('rendererMiB'),
            rebuilt: samples.reduce((a, s) => a + s.expected - s.reused, 0),
            total: samples.reduce((a, s) => a + s.expected, 0)
          }
          const report = {
            revision,
            sha: revision === 'before' ? process.env.BASE : process.env.GITHUB_SHA,
            fixture,
            counts,
            lines: 2000,
            os: process.platform,
            release: release(),
            arch: arch(),
            cpu: cpus()[0].model,
            metadata,
            observations,
            metrics,
            samples
          }
          await mkdir(directory, { recursive: true })
          await writeFile(
            join(directory, revision + '-' + fixture + '.json'),
            JSON.stringify(report, null, 2)
          )
          console.log(revision, fixture, metrics)
          if (process.env.GITHUB_STEP_SUMMARY) {
            await appendFile(
              process.env.GITHUB_STEP_SUMMARY,
              [
                '**' + fixture + ' / ' + revision + '**',
                'mean ready ' + metrics.ready.mean.toFixed(1) + ' ms',
                'P95 ' + metrics.ready.p95.toFixed(1) + ' ms',
                'rebuilt ' + metrics.rebuilt + '/' + metrics.total,
                'mean working set ' + metrics.app.mean.toFixed(1) + ' MiB'
              ].join(' · ') + '\n\n'
            )
          }
          if (revision === 'after')
            expect(observations.some((s) => s.level !== 'unknown' && s.memoryGiB > 0)).toBe(true)
        },
        300_000
      )
    }
  })
}
