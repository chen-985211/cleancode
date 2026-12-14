import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  _electron as electron,
  type ElectronApplication,
  type Locator,
  type Page
} from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type {} from '../../../fixtures/presentation/terminalMetadataLayout'
import { pollUntilState } from '../../../support/e2ePolling'
import { createElectronTestEnvironment } from '../../../support/electronTestEnvironment'
import { writeElectronComponentReport } from '../../../support/electronComponentWindow'

let application: ElectronApplication | undefined
let server: ViteDevServer | undefined
let profile: string | undefined
let page: Page
let electronVersion: string
const rendererErrors: string[] = []
const output = join(process.cwd(), 'test-results', 'terminal-metadata-layout')
const fixture = 'tests/fixtures/presentation/terminalMetadataLayout.html'

beforeAll(async () => {
  profile = await mkdtemp(join(tmpdir(), 'cleancode-terminal-metadata-'))
  await mkdir(output, { recursive: true })
  server = await createServer({
    configFile: false,
    cacheDir: join(profile, 'vite-cache'),
    optimizeDeps: { entries: [fixture] },
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }
  })
  await server.listen()
  application = await electron.launch({
    args: [
      join(process.cwd(), 'tests/fixtures/terminalRasterBrowser.mjs'),
      `--user-data-dir=${profile}`
    ],
    env: createElectronTestEnvironment(process.env, { CLEANCODE_RASTER_WINDOW_MODE: undefined })
  })
  page = await application.firstWindow()
  page.setDefaultTimeout(5_000)
  page.setDefaultNavigationTimeout(30_000)
  page.on('pageerror', (error) => rendererErrors.push(error.message))
  electronVersion = await application.evaluate(() => process.versions.electron)
  const windowState = await application.evaluate(async ({ BrowserWindow, screen }) => {
    const window = BrowserWindow.getAllWindows()[0]!
    if (!window.isVisible()) {
      await new Promise<void>((resolve) => window.once('show', resolve))
    }
    return {
      visible: window.isVisible(),
      focused: window.isFocused(),
      outside:
        window.getBounds().x >=
        Math.max(...screen.getAllDisplays().map(({ bounds }) => bounds.x + bounds.width))
    }
  })
  expect(windowState).toEqual({ visible: true, focused: false, outside: true })
}, 30_000)

beforeEach(({ onTestFinished }) => {
  rendererErrors.length = 0
  onTestFinished(({ task }) =>
    writeElectronComponentReport({
      directory: output,
      page,
      electronVersion,
      scenario: task.name,
      result: task.result?.state,
      rendererErrors,
      scope: 'Isolated production TerminalNode, React Flow and canvas context menu.'
    })
  )
})

afterAll(async () => {
  try {
    await application?.close()
  } finally {
    await server?.close()
    if (profile) await rm(profile, { recursive: true, force: true })
  }
})

describe.each([
  { theme: 'light', reducedMotion: false },
  { theme: 'dark', reducedMotion: true }
])('$theme theme, reduced motion $reducedMotion', ({ theme, reducedMotion }) => {
  let terminal: Locator
  beforeEach(async () => {
    await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' })
    // Let Vite load the module graph under the component readiness deadline.
    // The hook must outlive both Playwright deadlines so a failure identifies the slow step.
    await page.goto(`${server!.resolvedUrls!.local[0]}${fixture}?theme=${theme}`, {
      waitUntil: 'commit',
      timeout: 10_000
    })
    terminal = page.locator('[data-terminal-block-id="terminal-1"]')
    await terminal
      .getByRole('button', { name: 'Terminal 1 编辑终端信息' })
      .waitFor({ timeout: 45_000 })
  }, 60_000)

  const scenario = `keeps the bottom-edge editor usable in '${theme}' with reduced motion ${reducedMotion}`
  it(scenario, { timeout: 30_000 }, async () => {
    expect(await page.locator('[data-workbench-canvas-obstruction]').count()).toBeGreaterThan(0)
    const viewportBefore = await page.locator('.react-flow__viewport').getAttribute('style')
    const motion = await terminal.evaluateHandle((node) => {
      const bounds = node.getBoundingClientRect()
      let entered = false
      let exited = false
      let fieldsMoved = false
      let terminalSizeStable = true
      let frame = 0
      const sample = () => {
        const current = node.getBoundingClientRect()
        terminalSizeStable &&=
          Math.abs(current.width - bounds.width) < 1 && Math.abs(current.height - bounds.height) < 1
        const surface = node.querySelector('.terminal-metadata-surface')
        if (surface) {
          const opacity = Number(getComputedStyle(surface).opacity)
          entered ||= opacity > 0 && opacity < 1
          exited ||= surface.getAttribute('data-surface-motion-state') === 'closing'
        }
        for (const fields of node.querySelectorAll('[data-terminal-fields-motion]')) {
          const opacity = Number(getComputedStyle(fields).opacity)
          fieldsMoved ||= opacity > 0 && opacity < 1 && fields.getBoundingClientRect().height > 0
        }
        frame = requestAnimationFrame(sample)
      }
      frame = requestAnimationFrame(sample)
      return {
        stop: () => {
          cancelAnimationFrame(frame)
          return { entered, exited, fieldsMoved, terminalSizeStable }
        }
      }
    })
    try {
      const editButton = terminal.getByRole('button', { name: 'Terminal 1 编辑终端信息' })
      await editButton.click()
      await terminal.getByRole('textbox', { name: '启动命令' }).fill('node service-fixture.mjs')
      async function chooseConfiguration(label: string, value: string): Promise<void> {
        await terminal.getByRole('button', { name: label, exact: true }).click()
        await page
          .getByRole('menu', { name: label, exact: true })
          .locator(`[data-choice-value="${value}"]`)
          .click()
      }
      await expectExpandedMetadataForm(terminal)
      await page.screenshot({
        path: join(output, `${theme}-${reducedMotion}-terminal-edit-task.png`)
      })
      await terminal.getByRole('radio', { name: '服务', exact: true }).check()
      await terminal.getByLabel('服务就绪方式').waitFor()
      await chooseConfiguration('服务就绪方式', 'tcp')
      await chooseConfiguration('端口策略', 'fixed')
      await terminal.getByRole('textbox', { name: '服务端口' }).waitFor()
      await chooseConfiguration('访问协议', 'http')
      await terminal.getByRole('textbox', { name: '服务端口' }).fill('5173')
      await chooseConfiguration('端口注入方式', 'environment')
      const environmentVariable = terminal.getByRole('textbox', { name: '环境变量名称' })
      await environmentVariable.waitFor()
      await environmentVariable.fill('PORT')
      await pollUntilState({
        description: 'all terminal configuration menus to finish closing',
        observe: () => page.locator('.choice-select-menu').count(),
        accept: (count) => count === 0,
        timeoutMs: 5_000
      })
      // Check the largest form under both palettes without re-entering its configuration.
      for (const palette of [theme, theme === 'light' ? 'dark' : 'light']) {
        await page.evaluate((value) => (document.documentElement.dataset.theme = value), palette)
        await expectExpandedMetadataForm(terminal)
        await page.screenshot({
          path: join(output, `${palette}-${reducedMotion}-terminal-edit-service.png`)
        })
      }
      await terminal.getByRole('button', { name: '保存终端信息', exact: true }).click()
      await terminal.locator('.terminal-metadata-surface').waitFor({ state: 'detached' })
      expect(await motion.evaluate((recorder) => recorder.stop())).toEqual({
        entered: true,
        exited: true,
        fieldsMoved: true,
        terminalSizeStable: true
      })
      expect(await page.locator('.react-flow__viewport').getAttribute('style')).toBe(viewportBefore)
    } finally {
      await motion.evaluate((recorder) => recorder.stop())
      await motion.dispose()
    }

    await page.getByRole('button', { name: 'Terminal 1 编辑终端信息' }).click()
    await expectExpandedMetadataForm(terminal)
    expect(await terminal.getByRole('textbox', { name: '启动命令' }).inputValue()).toBe(
      'node service-fixture.mjs'
    )
    expect(await terminal.getByRole('textbox', { name: '服务端口' }).inputValue()).toBe('5173')
    await page.keyboard.press('Escape')
    await terminal.getByRole('form').waitFor({ state: 'detached' })
    expect(rendererErrors).toEqual([])
  })
})

async function expectExpandedMetadataForm(terminal: Locator): Promise<void> {
  await pollUntilState({
    description: 'terminal metadata surface and field motion to settle',
    observe: () =>
      terminal.evaluate(
        (node) =>
          node
            .querySelector('.terminal-metadata-surface')
            ?.getAttribute('data-surface-motion-state') === 'open' &&
          [...node.querySelectorAll('[data-terminal-fields-motion]')].every(
            (fields) => fields.getAttribute('data-terminal-fields-motion') === 'open'
          )
      ),
    accept: Boolean,
    timeoutMs: 5_000
  })
  const layout = await terminal.evaluate((node) => {
    const form = node.querySelector('.terminal-metadata-form')
    const body = node.querySelector('.terminal-metadata-form__body')
    if (!(form instanceof HTMLElement) || !(body instanceof HTMLElement)) return null
    const bounds = form.getBoundingClientRect()
    const canvas = node.closest('.react-flow')!.getBoundingClientRect()
    const trigger = node.querySelector('.terminal-node__action--edit')!.getBoundingClientRect()
    const intersects = (other: DOMRect) =>
      bounds.left < other.right &&
      bounds.right > other.left &&
      bounds.top < other.bottom &&
      bounds.bottom > other.top
    const parameters = form.querySelectorAll('.terminal-execution-config__grid > label')
    const firstParameter = parameters[0]?.getBoundingClientRect()
    const secondParameter = parameters[1]?.getBoundingClientRect()
    return {
      hasInternalScroll: body.scrollHeight > body.clientHeight,
      insideCanvas:
        bounds.left >= canvas.left &&
        bounds.top >= canvas.top &&
        bounds.right <= canvas.right &&
        bounds.bottom <= canvas.bottom,
      toggleUncovered: !intersects(trigger),
      avoidsCanvasChrome: [
        ...document.querySelectorAll('[data-workbench-canvas-obstruction]')
      ].every((element) => !intersects(element.getBoundingClientRect())),
      parametersShareRow: Boolean(
        firstParameter &&
        secondParameter &&
        Math.abs(firstParameter.top - secondParameter.top) < 1 &&
        firstParameter.right < secondParameter.left
      ),
      actionsInsideForm: [
        '.terminal-metadata-form__header',
        '.terminal-metadata-form__footer'
      ].every((selector) => {
        const element = form.querySelector(selector)
        if (!element) return false
        const rect = element.getBoundingClientRect()
        return rect.top >= bounds.top && rect.bottom <= bounds.bottom
      })
    }
  })
  expect(layout).toEqual({
    hasInternalScroll: false,
    insideCanvas: true,
    toggleUncovered: true,
    avoidsCanvasChrome: true,
    parametersShareRow: true,
    actionsInsideForm: true
  })
}

it('keeps the canvas cursor asset and hotspot across pane and terminal drag states', async () => {
  await page.goto(`${server!.resolvedUrls!.local[0]}${fixture}?interactions`)
  const pane = page.locator('.react-flow__pane')
  const node = page.locator('.react-flow__node.draggable')
  const header = node.locator('.terminal-node__header')
  await header.waitFor()
  const cursor = (target: Locator) => target.evaluate((element) => getComputedStyle(element).cursor)
  const expected = await cursor(pane)
  expect(expected).toMatch(/\s3 3, default$/)
  const loaded = await pane.evaluate(async (el) => {
    const url = /url\("([^"]+)"\)/.exec(getComputedStyle(el).cursor)?.[1]
    if (!url) throw new Error('Missing canvas cursor image')
    const image = new Image()
    image.src = url
    await image.decode()
    return (
      image.naturalWidth > 0 &&
      (url.includes('canvas-pointer.svg') || url.startsWith('data:image/svg+xml'))
    )
  })
  expect(loaded).toBe(true)
  expect(await cursor(header)).toBe(expected)
  for (const element of [pane, node]) {
    expect(await cursor(element)).toBe(expected)
    await element.evaluate((el) => el.classList.add('dragging'))
    expect(await cursor(element)).toBe(expected)
    await element.evaluate((el) => el.classList.remove('dragging'))
  }
})

const maximumMenuAnchorAxisDriftPixels = 8.5

it('keeps the pointer anchor through menu opening, closing and reversal', async () => {
  await page.clock.install({ time: new Date('2025-01-01T00:00:00Z') })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(`${server!.resolvedUrls!.local[0]}${fixture}?interactions`)
  await page.locator('.terminal-node__header').waitFor()
  await page.clock.pauseAt(new Date('2025-01-01T01:00:00Z'))

  const pane = page.locator('.react-flow__pane')
  await pane.waitFor({ state: 'visible' })
  const point = await pane.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    return { x: bounds.left + 120, y: bounds.top + 120 }
  })
  const menu = page.locator('[role="menu"][aria-label="画布操作"]')
  async function expectSettledMenu() {
    await page.clock.runFor(1_000)
    const presentation = await menu.evaluate(readMenuPresentation)
    expectPointsWithinAxisTolerance(presentation.anchor, point)
    expect(presentation).toMatchObject({ scale: 1, opacity: 1, interactive: true, inert: false })
    await menu.getByRole('menuitem').first().click({ trial: true })
    return presentation
  }

  await page.mouse.click(point.x, point.y, { button: 'right' })
  await page.locator('[role="menu"][aria-label="画布操作"][data-interactive="true"]').waitFor({
    state: 'attached'
  })
  // Advance six animation frames in each direction, even when the CI renderer is busy.
  const intermediateTimeMs = 96
  await page.clock.runFor(intermediateTimeMs)
  const openingPresentation = await menu.evaluate(readMenuPresentation)
  const openPresentation = await expectSettledMenu()

  expectCompactPresentation(openingPresentation, openPresentation)
  expectPointsWithinAxisTolerance(openingPresentation.anchor, point)
  const dismissLayerPresentation = await page
    .getByTestId('canvas-menu-dismiss-layer')
    .evaluate((element) => {
      const styles = getComputedStyle(element)
      return {
        backgroundColor: styles.backgroundColor,
        opacity: styles.opacity,
        pointerEvents: styles.pointerEvents
      }
    })
  expect(dismissLayerPresentation).toEqual({
    backgroundColor: 'rgba(0, 0, 0, 0)',
    opacity: '1',
    pointerEvents: 'auto'
  })

  await page.mouse.click(point.x, point.y, { button: 'right' })
  await page.clock.runFor(intermediateTimeMs)
  const closingPresentation = await menu.evaluate(readMenuPresentation)
  expectCompactPresentation(closingPresentation, openPresentation)
  expect(closingPresentation.interactive).toBe(false)
  expect(closingPresentation.ariaHidden).toBe('true')
  expect(closingPresentation.inert).toBe(true)
  expectPointsWithinAxisTolerance(closingPresentation.anchor, point)
  expectPointsWithinAxisTolerance(closingPresentation.anchor, openingPresentation.anchor)

  const liveMenu = await menu.elementHandle()
  await page.mouse.click(point.x, point.y, { button: 'right' })
  expect(await menu.evaluate((element, retained) => element === retained, liveMenu)).toBe(true)
  expect(await page.locator('[role="menu"][data-interactive="true"]').count()).toBe(1)
  await liveMenu?.dispose()
  const reopened = await expectSettledMenu()
  expect(reopened.rect).toEqual(openPresentation.rect)
  await page.keyboard.press('Escape')
  await page.clock.resume()
  await menu.waitFor({ state: 'detached' })
}, 30_000)

interface RenderedMenuPresentation {
  readonly anchor: { readonly x: number; readonly y: number }
  readonly interactive: boolean
  readonly ariaHidden: string | null
  readonly inert: boolean
  readonly opacity: number
  readonly rect: { readonly height: number; readonly width: number }
  readonly scale: number
  readonly transform: string
}

function readMenuPresentation(element: Element): RenderedMenuPresentation {
  const styles = getComputedStyle(element)
  const transform = styles.transform
  const matrix = transform === 'none' ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(transform)
  const rect = element.getBoundingClientRect()
  const [originX = 0, originY = 0] = styles.transformOrigin
    .split(/\s+/)
    .map((value) => Number.parseFloat(value))
  const scaleX = Math.hypot(matrix.a, matrix.b)
  const scaleY = Math.hypot(matrix.c, matrix.d)

  return {
    anchor: {
      x: rect.left + scaleX * originX,
      y: rect.top + scaleY * originY
    },
    interactive: element.getAttribute('data-interactive') === 'true',
    ariaHidden: element.getAttribute('aria-hidden'),
    inert: element.hasAttribute('inert'),
    opacity: Number.parseFloat(styles.opacity),
    rect: {
      height: rect.height,
      width: rect.width
    },
    scale: (scaleX + scaleY) / 2,
    transform
  }
}

function expectCompactPresentation(
  current: RenderedMenuPresentation,
  open: RenderedMenuPresentation
): void {
  expect(current.transform).not.toBe('none')
  expect(current.opacity).toBeGreaterThan(0)
  expect(current.scale).toBeGreaterThan(0)
  expect(current.scale).toBeLessThan(0.98)
  expect(current.rect.width).toBeGreaterThan(0)
  expect(current.rect.width).toBeLessThan(open.rect.width)
  expect(current.rect.height).toBeGreaterThan(0)
  expect(current.rect.height).toBeLessThan(open.rect.height)
}

function expectPointsWithinAxisTolerance(
  first: { readonly x: number; readonly y: number },
  second: { readonly x: number; readonly y: number }
): void {
  expect(Math.abs(first.x - second.x)).toBeLessThanOrEqual(maximumMenuAnchorAxisDriftPixels)
  expect(Math.abs(first.y - second.y)).toBeLessThanOrEqual(maximumMenuAnchorAxisDriftPixels)
}
