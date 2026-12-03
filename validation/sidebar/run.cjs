const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { build } = require('vite')
const react = require('@vitejs/plugin-react').default
const { _electron } = require('playwright')
const { initialize, toggle, fixedClocks, graphTiming } = require('./window.cjs')
const { addTerminals, sample } = require('./terminal.cjs')

const root = process.cwd()
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trimEnd()
const before = git('rev-parse', '2a933807')
const after = git('rev-parse', '3ad5a918')
const out = path.join(root, 'test-results', 'sidebar-platform-comparison')
const changed = git('diff', '--name-only', before, after, '--', 'src').split('\n')
const median = (arr) => {
  const sorted = arr.slice().sort((a, b) => a - b)
  if (!sorted.length) return null
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
}
function replaceOnce(text, a, b) {
  assert.equal(text.split(a).length, 2, 'Unknown source shape: ' + a)
  return text.replace(a, () => b)
}
function instrument(version) {
  const sources = new Map(
    changed.map((f) => [f, git('show', (version === 'before' ? before : after) + ':' + f)])
  )
  return {
    name: 'isolated-sidebar-measurement',
    enforce: 'pre',
    load(id) {
      const key = path.relative(root, id).split(path.sep).join('/')
      return sources.get(key)
    },
    transform(code, id) {
      const name = id.replaceAll('\\', '/')
      if (name.endsWith('/workbench/CanvasStatusbarGlass.tsx')) {
        const line =
          version === 'before'
            ? "map.setAttribute('href', canvas.toDataURL())"
            : 'texture = { size, url: canvas.toDataURL() }'
        let result = replaceOnce(
          code,
          "const canvas = document.createElement('canvas')",
          "const began = performance.now()\nconst canvas = document.createElement('canvas')"
        )
        return replaceOnce(
          result,
          line,
          line +
            '\n;globalThis.__workbenchAudit.maps.push({width,height,ms:performance.now()-began})'
        )
      }
      if (name.endsWith('/project-sidebar/useProjectSidebarMotion.ts'))
        return replaceOnce(
          code,
          'createProjectSidebarMotionController({',
          'createProjectSidebarMotionController({\n scheduler:globalThis.__workbenchAudit.scheduler,'
        )
      if (name.endsWith('/shell/AppShell.tsx'))
        return replaceOnce(
          code,
          '  const projectSidebarMotion = useProjectSidebarMotion(',
          '  globalThis.__workbenchAudit.registry=terminalSurfaceRegistry\n  const projectSidebarMotion = useProjectSidebarMotion('
        )
      if (name.endsWith('/renderer-bootstrap/main.tsx')) {
        const graph =
          version === 'before'
            ? 'listCanvasArrangementItems as projectItems'
            : 'createCanvasArrangementItemProjector'
        return (
          code +
          '\nimport {' +
          graph +
          '} from "../../presentation/app-shell/projections/workbenchCanvasArrangementSelection"\n' +
          'import {createProjectSidebarMotionController} from "../../presentation/app-shell/shell/project-sidebar/projectSidebarMotion"\n' +
          'import {createTerminalXtermSurface} from "../../contexts/run/presentation/terminal-surface/terminalXtermSurface"\n' +
          'Object.assign(globalThis.__workbenchAudit,{createProjectSidebarMotionController,createTerminalXtermSurface,projectItems:' +
          (version === 'before' ? 'projectItems' : 'createCanvasArrangementItemProjector()') +
          '})'
        )
      }
    }
  }
}

async function runVersion(version, record) {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'sidebar-comparison-'))
  let app, page
  try {
    const bundle = path.join(scratch, 'renderer')
    await build({
      root,
      configFile: false,
      base: './',
      logLevel: 'error',
      cacheDir: path.join(scratch, 'cache'),
      plugins: [instrument(version), react()],
      build: {
        outDir: bundle,
        emptyOutDir: true,
        target: 'esnext',
        rollupOptions: { input: path.join(root, 'index.html') }
      }
    })
    const env = { ...process.env, CLEANCODE_RASTER_WINDOW_MODE: 'offscreen' }
    for (const key of Object.keys(env))
      if (key.toLowerCase() === 'electron_run_as_node') delete env[key]
    app = await _electron.launch({
      executablePath: require('electron'),
      args: [
        path.join(root, 'tests', 'fixtures', 'terminalRasterBrowser.mjs'),
        '--user-data-dir=' + path.join(scratch, 'profile')
      ],
      env,
      timeout: 45000
    })
    page = await app.firstWindow()
    page.on('pageerror', (err) => record.errors.push(err.message))
    const cdp = await page.context().newCDPSession(page)
    record.systemPreferences = await page.evaluate(() => ({
      reducedTransparency: matchMedia('(prefers-reduced-transparency: reduce)').matches,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches
    }))
    const normal = {
      features: [
        { name: 'prefers-reduced-transparency', value: 'no-preference' },
        { name: 'prefers-reduced-motion', value: 'no-preference' }
      ]
    }
    await cdp.send('Emulation.setEmulatedMedia', normal)
    await page.addInitScript(initialize)
    await page.goto(pathToFileURL(path.join(bundle, 'index.html')).href)
    await page.waitForFunction(
      () =>
        window.__workbenchAudit.registry &&
        document.querySelector('.canvas-statusbar-glass') &&
        getComputedStyle(document.querySelector('.canvas-statusbar-glass')).backdropFilter !==
          'none' &&
        document.querySelector('.project-sidebar__motion-surface')?.dataset
          .projectSidebarMotionState === 'expanded'
    )
    await page.evaluate(() => document.fonts.ready)
    record.environment = await app.evaluate(async ({ BrowserWindow, screen, app }) => {
      const w = BrowserWindow.getAllWindows()[0]
      if (!w.isVisible()) await new Promise((resolve) => w.once('show', resolve))
      const b = w.getBounds(),
        display = screen.getPrimaryDisplay()
      return {
        platform: process.platform,
        arch: process.arch,
        electron: process.versions.electron,
        chromium: process.versions.chrome,
        screenHz: display.displayFrequency,
        scale: display.scaleFactor,
        bounds: b,
        visible: w.isVisible(),
        focused: w.isFocused(),
        offscreen: screen
          .getAllDisplays()
          .every(
            ({ bounds: d }) =>
              b.x >= d.x + d.width ||
              b.x + b.width <= d.x ||
              b.y >= d.y + d.height ||
              b.y + b.height <= d.y
          ),
        graphics: app.getGPUFeatureStatus()
      }
    })
    assert.ok(
      record.environment.visible && !record.environment.focused && record.environment.offscreen,
      'Expected isolated visible Electron window: ' + JSON.stringify(record.environment)
    )
    record.clocks = await page.evaluate(fixedClocks)
    record.graph = await page.evaluate(graphTiming)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
    const go = (cap = 0, reverse = false) => page.evaluate(toggle, { cap, reverse })
    record.firstClose = await go()
    record.firstOpen = await go()
    for (const cpu of [1, 4]) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
      for (const cap of cpu === 1 ? [0, 30, 60, 120] : [0]) {
        for (let pair = 0; pair < 3; pair++)
          for (let direction = 0; direction < 2; direction++) {
            const row = await go(cap)
            record.toggles.push({ ...row, cpu })
          }
      }
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    for (const cap of [30, 60, 120]) {
      record.reversals.push(await go(cap, true))
      await go(cap)
    }
    await page
      .locator('.app-shell__statusbar')
      .screenshot({ path: path.join(out, version + '-footer.png') })
    await page.screenshot({ path: path.join(out, version + '-workbench.png') })
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-reduced-transparency', value: 'reduce' },
        { name: 'prefers-reduced-motion', value: 'no-preference' }
      ]
    })
    for (let i = 0; i < 2; i++) record.reduced.push(await go())
    assert.ok(record.reduced.every((row) => row.filter === 'off'))
    await cdp.send('Emulation.setEmulatedMedia', normal)
    assert.ok(
      record.toggles.every((row) => row.filter === 'on'),
      'Primary comparison needs identical visible glass'
    )
    if (version === 'after') {
      assert.ok(record.firstClose.mapCount <= 1 && record.firstOpen.mapCount <= 1)
      assert.ok(
        record.toggles.every((row) => row.mapCount === 0),
        'Stable endpoints encoded again'
      )
      assert.ok(
        record.reduced.every((row) => row.mapCount === 0),
        'Encoded an invisible texture'
      )
    }
    await page.evaluate(addTerminals)
    await page.waitForFunction(
      () =>
        window.__workbenchAudit.terms.length === 4 &&
        window.__workbenchAudit.terms.every(
          (t) =>
            t.host.dataset.terminalContentReady === 'true' &&
            t.lease.surface.rasterTarget.getRasterPriority() === 'visible'
        ),
      undefined,
      { timeout: 35000 }
    )
    record.terminalRenderers = await page.evaluate(() =>
      window.__workbenchAudit.terms.map((t) => t.host.dataset.terminalRenderer)
    )
    let number = 0
    for (let i = 0; i < 4; i++)
      for (const moving of i % 2 ? [true, false] : [false, true])
        record.logs.push(await page.evaluate(sample, { moving, number: ++number }))
    assert.equal(record.errors.length, 0, JSON.stringify(record.errors))
    record.ok = true
    const native = record.toggles.filter((t) => t.cpu === 1 && t.cap === 0)
    console.log(
      version,
      JSON.stringify({
        environment: record.environment.platform,
        display: record.environment.screenHz,
        textureCount: median(native.map((t) => t.mapCount)),
        t90: median(native.map((t) => t.t90)),
        graphMs: median(record.graph),
        logMs: median(
          record.logs.filter((l) => l.moving).flatMap((l) => l.drained.map((s) => s.latency))
        )
      })
    )
  } catch (error) {
    if (page)
      await page
        .screenshot({ path: path.join(out, version + '-failure.png'), timeout: 5000 })
        .catch(() => {})
    record.failure = String(error.stack ?? error)
    throw error
  } finally {
    if (app) await app.close()
    await fs.rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

async function main() {
  await fs.mkdir(out, { recursive: true })
  const report = {
    before,
    after,
    scope:
      'Production Electron workbench in a non-activating window. Native RAF and capped sidebar callbacks use wall time. Explicit 30/60/120 Hz clocks test the trajectory independently of the host display. Four visible xterms receive synthetic logs, without a PTY. Drag CPU timings cover the production arrangement projection.',
    versions: {}
  }
  try {
    for (const version of ['before', 'after']) {
      const record = (report.versions[version] = {
        errors: [],
        toggles: [],
        reversals: [],
        reduced: [],
        logs: []
      })
      await runVersion(version, record)
      await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2))
    }
  } finally {
    await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2))
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
