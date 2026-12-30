import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type {} from '../../../fixtures/agentWorkspacePresentation'
import { uxEnvironment, writeTimingReport } from '../../../support/uxMeasurements'
import { createElectronTestEnvironment } from '../../../support/electronTestEnvironment'

let application: ElectronApplication | undefined
let server: ViteDevServer | undefined
let profile: string | undefined
let page: Page

beforeAll(async () => {
  profile = await mkdtemp(join(tmpdir(), 'cleancode-agent-workspace-'))
  server = await createServer({
    configFile: false,
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }
  })
  await server.listen()
  application = await electron.launch({
    env: createElectronTestEnvironment(),
    args: [
      join(process.cwd(), 'tests/fixtures/terminalRasterBrowser.mjs'),
      `--user-data-dir=${profile}`
    ]
  })
  page = await application.firstWindow()
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value(this: HTMLCanvasElement, kind: string, options?: Record<string, unknown>) {
        if (kind === 'webgl2' && location.search.includes('dom')) return null
        return Reflect.apply(getContext, this, [
          kind,
          kind === 'webgl2' ? { ...options, preserveDrawingBuffer: true } : options
        ])
      }
    })
  })
}, 30_000)

afterEach(async () => {
  await page?.evaluate(() => window.agentWorkspacePresentation?.dispose())
})

afterAll(async () => {
  try {
    await application?.close()
  } finally {
    await server?.close()
    if (profile) await rm(profile, { recursive: true, force: true })
  }
})

it.each(['webgl', 'dom'] as const)(
  'keeps all six Agent consoles painted through repeated workspace returns with %s',
  async (renderer) => {
    await mountAgentWorkspace(renderer)
    await page.evaluate(() => window.agentWorkspacePresentation.remember())
    await page.evaluate(() => window.agentWorkspacePresentation.select('second'))
    await waitForReady()
    await page.evaluate(() => window.agentWorkspacePresentation.remember())
    const baseline = await page.evaluate(() => window.agentWorkspacePresentation.state().counts)
    const results = []
    for (const workspace of ['first', 'second', 'first', 'second', 'first', 'second'] as const) {
      const result = await page.evaluate(
        (target) => window.agentWorkspacePresentation.switchTo(target),
        workspace
      )
      results.push(result)
      expect(result.counts).toEqual(baseline)
      expect(result.firstFrameMs).toBeGreaterThanOrEqual(0)
      expect(result.frames).toHaveLength(20)
      for (const frame of result.frames) {
        expect(frame).toHaveLength(6)
        for (const terminal of frame) {
          expect(terminal).toMatchObject({ ready: true, reused: true })
          expect(terminal.key.startsWith(workspace)).toBe(true)
          if (renderer === 'webgl') {
            expect(terminal.colors.length).toBeGreaterThan(0)
            for (const color of terminal.colors)
              expect(color).toEqual(workspace === 'first' ? [0, 128, 0, 255] : [0, 0, 192, 255])
          } else expect(terminal.text).toContain(`${terminal.key} latest 1`)
        }
      }
    }
    const output = join(process.cwd(), 'test-results/agent-workspace-presentation')
    await writeTimingReport(
      `agent-workspace-presentation/${renderer}.json`,
      { ...(await uxEnvironment(application!)), renderer, consoles: 6 },
      { firstFrameMs: results.map((result) => result.firstFrameMs) },
      { baseline, results }
    )
    await page.screenshot({ path: join(output, `${renderer}.png`) })
  },
  30_000
)

it('releases background GPU contexts before terminal streams and repaints without blank rows or a resize', async () => {
  await page.goto(
    `${server!.resolvedUrls!.local[0]}tests/fixtures/agentWorkspacePresentation.html?oversubscribed`
  )
  const ready = () =>
    page.waitForFunction(
      () => {
        const frames = window.agentWorkspacePresentation?.state().frames
        return frames?.length === 8 && frames.every((frame) => frame.ready && frame.colors.length)
      },
      undefined,
      { timeout: 7000 }
    )
  await ready()
  await page.evaluate(() => {
    window.agentWorkspacePresentation.remember()
    window.agentWorkspacePresentation.select('second')
  })
  await ready()
  const before = await page.evaluate(() => {
    window.agentWorkspacePresentation.remember()
    return window.agentWorkspacePresentation.state()
  })
  expect(before.diagnostics.surfaceCount).toBe(16)
  expect(before.diagnostics.webglSurfaceCount).toBeLessThan(16)
  expect(before.counts.detaches).toBe(0)
  // A quick hop back should reuse the DOM grid without tearing down the other
  // workspace's GPU contexts. A stable visit below still promotes every grid.
  const rapid = await page.evaluate(async () => {
    const fixture = window.agentWorkspacePresentation
    const states = []
    for (const workspace of ['first', 'second'] as const) {
      fixture.select(workspace)
      await new Promise(requestAnimationFrame)
      const state = fixture.state()
      states.push({ key: state.frames[0]?.key, gpu: state.diagnostics.webglSurfaceCount })
    }
    return states
  })
  expect(rapid).toEqual(
    ['first', 'second'].map((name) => ({
      key: expect.stringMatching(new RegExp('^' + name)),
      gpu: before.diagnostics.webglSurfaceCount
    }))
  )
  for (const workspace of ['first', 'second', 'first'] as const) {
    const result = await page.evaluate(
      (target) =>
        window.agentWorkspacePresentation.switchTo(target, target === 'second' ? 'sync' : true),
      workspace
    )
    expect(result.counts).toEqual(before.counts)
    for (const [index, frame] of result.frames.entries()) {
      expect(frame).toHaveLength(8)
      for (const terminal of frame) {
        expect(terminal).toMatchObject({ ready: true, reused: true })
        expect(terminal.key.startsWith(workspace)).toBe(true)
        if (!terminal.colors.length) expect(terminal.text).toContain(terminal.key + ' latest 1')
        for (const color of terminal.colors)
          expect(
            color,
            `${terminal.key} frame ${index} after ${result.frames[index - 1]?.find((v) => v.key === terminal.key)?.colors.length ?? 'initial'} raster rows`
          ).toEqual(workspace === 'first' ? [0, 128, 0, 255] : [0, 0, 192, 255])
      }
    }
    await ready()
  }
  const after = await page.evaluate(() => window.agentWorkspacePresentation.state())
  expect(after.counts).toEqual(before.counts)
  expect(after.diagnostics.surfaceCount).toBe(16)
  expect(after.diagnostics.webglSurfaceCount).toBeLessThan(16)
}, 30_000)

it.each(['webgl', 'dom'] as const)(
  'keeps a stable grid when rebuilding an evicted Agent view with %s',
  async (renderer) => {
    await mountAgentWorkspace(renderer)
    await page.evaluate(() => window.agentWorkspacePresentation.select('second'))
    await waitForReady()
    const before = await page.evaluate(() => {
      const fixture = window.agentWorkspacePresentation
      fixture.evict('first-0')
      return fixture.state().counts
    })
    await page.evaluate(() => window.agentWorkspacePresentation.select('first'))
    await waitForReady()
    const counts = await page.evaluate(() => window.agentWorkspacePresentation.state().counts)
    expect(counts.snapshots).toBe(before.snapshots + 1)
    expect(counts.resizes).toBe(before.resizes)
  }
)

it.each(['history', 'history-full'])(
  'restores the same history line in a new Agent view without another session attach (%s)',
  async (history) => {
    await page.goto(
      `${server!.resolvedUrls!.local[0]}tests/fixtures/agentWorkspacePresentation.html?dom&${history}`
    )
    await waitForReady()
    const screen = page.locator(
      '[data-current-workspace] [data-agent-terminal-agent-id="first-0"] .xterm-screen'
    )
    const firstLine = () => screen.locator('.xterm-rows > div').first().textContent()
    expect(await firstLine()).toContain('first-0 latest 1')
    await screen.hover()
    await page.mouse.wheel(0, -310)
    await expect.poll(firstLine).toContain('first-0 row ')
    const line = await firstLine()
    await page.evaluate(() => {
      window.agentWorkspacePresentation.remember()
      window.agentWorkspacePresentation.select('second')
    })
    await waitForReady()
    const before = await page.evaluate(() => {
      const fixture = window.agentWorkspacePresentation
      fixture.evict('first-0')
      return fixture.state().counts
    })
    await page.evaluate(() => window.agentWorkspacePresentation.select('first'))
    await waitForReady()
    const { frames, counts } = await page.evaluate(() => window.agentWorkspacePresentation.state())
    expect(counts.agentAttachments).toBe(before.agentAttachments)
    expect(counts.snapshots).toBe(before.snapshots + 1)
    expect(frames.filter((frame) => !frame.reused).map((frame) => frame.key)).toEqual(['first-0'])
    expect(await firstLine()).toEqual(line)
  },
  15_000
)

it('keeps the Agent terminal grid and scrollbar aligned with its content frame', async () => {
  await mountAgentWorkspace('webgl')
  const terminal = page.locator('.agent-terminal-viewport').first()
  await page.waitForFunction(() => {
    const viewport = document.querySelector<HTMLElement>('.agent-terminal-viewport')
    const cellWidth = viewport
      ?.querySelector('.xterm-helper-textarea')
      ?.getBoundingClientRect().width
    // Renderer activation can finish before xterm paints its first cell geometry.
    return viewport?.dataset.terminalRendererReady === 'true' && (cellWidth ?? 0) > 0
  })

  const rightInsets = await terminal.evaluate((element) => {
    const terminalElement = element as HTMLElement
    const terminalShell = terminalElement.closest('.agent-console__terminal-shell')
    const scrollbarViewport = terminalElement.querySelector('.xterm-viewport')
    const terminalScreen = terminalElement.querySelector('.xterm-screen')
    const helperTextarea = terminalElement.querySelector('.xterm-helper-textarea')

    if (!terminalShell || !scrollbarViewport || !terminalScreen || !helperTextarea) {
      throw new Error('Agent terminal layout is incomplete.')
    }

    const shellRight = terminalShell.getBoundingClientRect().right
    const terminalBounds = terminalElement.getBoundingClientRect()
    const presentationScale = terminalBounds.width / terminalElement.offsetWidth
    const cellWidth = helperTextarea.getBoundingClientRect().width
    const xtermDefaultScrollbarWidth = 15
    const fitScrollbarReservation = xtermDefaultScrollbarWidth * presentationScale

    if (!Number.isFinite(cellWidth) || cellWidth <= 0) {
      throw new Error('Agent terminal cell geometry is invalid.')
    }

    return {
      maximumScreen: cellWidth + fitScrollbarReservation + 1,
      screen: shellRight - terminalScreen.getBoundingClientRect().right,
      scrollbar: shellRight - scrollbarViewport.getBoundingClientRect().right,
      terminal: shellRight - terminalBounds.right,
      thumbBorder: Number.parseFloat(
        getComputedStyle(scrollbarViewport, '::-webkit-scrollbar-thumb').borderRightWidth
      )
    }
  })

  expect(rightInsets.terminal).toBeLessThanOrEqual(1)
  expect(rightInsets.scrollbar).toBeLessThanOrEqual(1)
  expect(rightInsets.screen).toBeLessThanOrEqual(rightInsets.maximumScreen)
  expect(rightInsets.thumbBorder).toBe(0)
})

it('keeps full-width punctuation at a stable Agent terminal cell width', async () => {
  await mountAgentWorkspace('dom')
  const terminal = page.locator('.agent-terminal-viewport[data-terminal-renderer="dom"]').first()
  await terminal.locator('.xterm-rows').waitFor()
  const punctuationWidths = await terminal.evaluate((element) => {
    const helperContainer = element.querySelector('.xterm-helpers')
    const rows = element.querySelector('.xterm-rows')

    if (!helperContainer || !rows) {
      throw new Error('Agent terminal text metrics are unavailable.')
    }

    const rowStyle = getComputedStyle(rows)
    const measure = (text: string): number => {
      const sample = document.createElement('span')
      sample.textContent = text
      sample.style.display = 'inline-block'
      sample.style.fontFamily = rowStyle.fontFamily
      sample.style.fontKerning = 'none'
      sample.style.fontSize = rowStyle.fontSize
      sample.style.fontWeight = rowStyle.fontWeight
      sample.style.position = 'absolute'
      sample.style.visibility = 'hidden'
      sample.style.whiteSpace = 'pre'
      helperContainer.append(sample)
      const width = sample.getBoundingClientRect().width
      sample.remove()
      return width
    }

    return {
      repeated: measure('，'.repeat(32)) / 32,
      single: measure('，')
    }
  })

  expect(punctuationWidths.single).toBeGreaterThan(0)
  expect(Math.abs(punctuationWidths.repeated - punctuationWidths.single)).toBeLessThanOrEqual(0.1)
})

it('searches only the focused Agent, then returns keyboard input to its terminal', async () => {
  await mountAgentWorkspace('dom')
  const shell = page.locator('.agent-console__terminal-shell').first()
  const input = shell.locator('textarea.xterm-helper-textarea')
  await input.focus()
  await page.keyboard.press('Control+f')
  const search = shell.getByRole('searchbox')
  await search.waitFor({ timeout: 2500 })
  await search.fill('latest')
  await page.waitForFunction(
    () =>
      /^[1-9]\d* \/ [1-9]/u.test(
        document.querySelector('.terminal-search__results')?.textContent ?? ''
      ),
    undefined,
    { timeout: 2500 }
  )
  expect(await page.getByRole('searchbox').count()).toBe(1)
  const results = shell.locator('.terminal-search__results')
  const first = await results.textContent()
  await page.keyboard.press('Enter')
  await page.waitForFunction(
    (count) => document.querySelector('.terminal-search__results')?.textContent !== count,
    first,
    { timeout: 2500 }
  )
  await shell.screenshot({ path: join('test-results', 'terminal-previews', 'agent-search.png') })
  await page.keyboard.press('Escape')
  await search.waitFor({ state: 'hidden', timeout: 2500 })
  expect(await input.evaluate((element) => element === document.activeElement)).toBe(true)
})

async function mountAgentWorkspace(renderer: 'webgl' | 'dom') {
  await page.goto(
    `${server!.resolvedUrls!.local[0]}tests/fixtures/agentWorkspacePresentation.html?${renderer}`
  )
  await waitForReady()
}

async function waitForReady() {
  await page.waitForFunction(() => {
    const frames = window.agentWorkspacePresentation?.state().frames
    return frames?.length === 6 && frames.every((frame) => frame.ready)
  })
}
