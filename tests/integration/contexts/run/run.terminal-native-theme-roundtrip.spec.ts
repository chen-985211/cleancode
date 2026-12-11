// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { arch, release, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Terminal } from '@xterm/headless'
import { canonicalTerminalPalettes } from '../../../../src/contexts/run/application/dto/TerminalPalette.generated'
import { NodePtyTerminalProcessAdapter } from '../../../../src/contexts/run/infrastructure/pty/NodePtyTerminalProcessAdapter'
import { HeadlessTerminalModelAdapter } from '../../../../src/contexts/run/infrastructure/terminal-model/HeadlessTerminalModelAdapter'
import { CodexAgentProviderContribution } from '../../../../src/contexts/agent/infrastructure/providers/codex/CodexAgentProviderContribution'
import { pollUntilState } from '../../../support/e2ePolling'
import { sampleNativeTerminalTheme, terminalRows } from '../../../support/nativeTerminalThemePixels'
import {
  capturedCodexPalette,
  codexPalettePath,
  readNativeCodexPalette,
  codexTextRoles,
  type CodexStartupFields
} from '../../../support/codexStartupColorSamples'
import { saveNativeThemeComparison } from '../../../support/nativeTerminalThemeComparison'
import { useTerminalPresentationWindow } from '../../../support/terminalPresentationWindow'

const cli = process.env.CLEANCODE_REAL_CODEX_BINARY
const require = createRequire(import.meta.url)
const { Terminal: OutputObserver } = require('@xterm/headless') as { Terminal: typeof Terminal }
const output = resolve('test-results/native-terminal-roundtrip/ci')
const submitted = 'ThemeMessage24'
const reply = 'Theme reply received.'
const statusLabels = { model: 'gpt-6-astra', directory: 'theme-check' }
type Theme = 'light' | 'dark'
type Renderer = 'webgl' | 'dom'
type Program = 'codex' | 'program' | 'calibrate'
type Frame = {
  theme: Theme
  file: string
  fields?: CodexStartupFields
  sourceBackground: string | null
  sourceStatus: Awaited<ReturnType<typeof sampleNativeTerminalTheme>>['sourceStatus']
  colors: Awaited<ReturnType<typeof sampleNativeTerminalTheme>>['colors']
}

function swatchForegrounds() {
  return Object.values(readNativeCodexPalette(process.platform).foregrounds).flatMap((pair) => [
    pair.light,
    pair.dark
  ])
}

describe.skipIf(!cli)('real CLI theme round trips', () => {
  // A developer or CI shell can explicitly request monochrome output for its own commands.
  let codexVersion: string
  let baseUrl: string
  let projectRoot: string
  let project: string
  // Complete one real CLI submission locally so the message and draft appear in the same frame.
  const server = createServer((request, response) => {
    request.resume()
    if (request.method !== 'POST' || request.url !== '/v1/responses') {
      response.writeHead(404).end()
      return
    }
    const item = {
      id: 'msg_theme',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: reply }]
    }
    const events = [
      { type: 'response.created', response: { id: 'resp_theme' } },
      { type: 'response.output_item.done', item, output_index: 0 },
      { type: 'response.completed', response: { id: 'resp_theme', status: 'completed' } }
    ]
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.end(events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
  })
  beforeAll(async () => {
    vi.stubEnv('NO_COLOR', undefined)
    codexVersion = execFileSync(cli!, ['--version'], { encoding: 'utf8' }).trim()
    // Both directions show the same path. Each startup still gets its own fresh CODEX_HOME.
    projectRoot = await realpath(await mkdtemp(join(tmpdir(), 'cc-colors-')))
    project = join(projectRoot, statusLabels.directory)
    await mkdir(project)
    await copyFile(
      resolve('tests/fixtures/contexts/run/terminalThemeSwatches.mjs'),
      join(project, 'swatches.mjs')
    )
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a loopback TCP port')
    baseUrl = 'http://127.0.0.1:' + address.port + '/v1'
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    if (server.listening) await server[Symbol.asyncDispose]()
    if (projectRoot)
      await rm(projectRoot, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
  })
  const desktop = useTerminalPresentationWindow()
  const codex = new CodexAgentProviderContribution()
  async function captureSession(program: Program, source: Theme, renderer: Renderer) {
    const agent = program !== 'program'
    const target: Theme = source === 'light' ? 'dark' : 'light'
    const page = desktop.page
    const home = await mkdtemp(join(projectRoot, 'home-'))
    const name = [program, renderer, source].join('-')
    const scope = {
      projectId: 'test',
      projectDirectory: project,
      workspaceId: 'w',
      workspaceDirectory: project,
      gitBranch: null,
      blockId: 'b',
      sessionId: name,
      runId: name,
      generation: 1,
      ...(agent ? { owner: { kind: 'agent' as const, id: 'b' } } : {})
    }
    const processes = new NodePtyTerminalProcessAdapter()
    const model = new HeadlessTerminalModelAdapter()
    const frames: Frame[] = []
    let observer: Terminal | undefined
    let processId: number | undefined
    let exited = false
    let queue = Promise.resolve()
    let rendererError: unknown
    const failures: unknown[] = []
    async function writeReport() {
      const rows = observer ? terminalRows(observer) : []
      const dimensions = observer && { columns: observer.cols, rows: observer.rows }
      const environment = {
        platform: process.platform,
        release: release(),
        arch: arch(),
        electron: require('electron/package.json').version,
        codex: codexVersion
      }
      await writeFile(
        join(output, name + '.json'),
        JSON.stringify(
          { environment, program, renderer, source, processId, dimensions, frames, rows },
          null,
          2
        )
      )
    }
    try {
      await mkdir(output, { recursive: true })
      await writeFile(
        join(home, 'config.toml'),
        [
          'check_for_update_on_startup = false',
          // A genuine config warning exposes the warning label and its F2 key hint on every OS.
          'cleancode_palette_test_warning = true',
          'model = ' + JSON.stringify(statusLabels.model),
          'model_provider = "local"',
          '[model_providers.local]',
          'name = "Local renderer test"',
          'base_url = ' + JSON.stringify(baseUrl),
          'wire_api = "responses"',
          'supports_websockets = false',
          '[analytics]',
          'enabled = false',
          '[tui]',
          'status_line = ["model","current-dir"]',
          'status_line_use_colors = true',
          '[projects.' + JSON.stringify(project) + ']',
          'trust_level = "trusted"'
        ].join('\n')
      )
      await writeFile(
        join(home, 'auth.json'),
        JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'local-render-fixture' }),
        { mode: 0o600 }
      )
      await desktop.mountIndexedGlyphs(renderer, source, agent ? 'agent' : 'terminal')
      const dims = await page.evaluate(() => window.terminalIndexedFixture.dimensions())
      observer = new OutputObserver({ cols: dims.columns, rows: dims.rows, allowProposedApi: true })
      const screen = observer
      await page.evaluate(
        async (pairs) => {
          window.terminalIndexedFixture.setColorPairs(pairs)
          await window.terminalIndexedFixture.restoreContent('')
        },
        program === 'codex' ? codex.descriptor.terminalColorPairs : []
      )
      const viewport = page.locator('[data-terminal-content-ready="true"]')
      await viewport.waitFor()
      expect(await viewport.getAttribute('data-terminal-renderer')).toBe(renderer)
      let inputOffset = 0
      const write = (s: string) => processes.write(scope.sessionId, s)
      model.create({
        identity: scope,
        ...dims,
        workingDirectory: project,
        terminalSourceTheme: source,
        onQueryResponse: write,
        onFlowControlChange: () => {}
      })
      await model.attachView({
        identity: scope,
        viewId: 'v',
        onOutput: ({ output }) => {
          queue = queue
            .then(async () => {
              await new Promise<void>((parsed) => screen.write(output.data, parsed))
              const inputs = await page.evaluate(
                async ({ data, offset }) => {
                  const fixture = window.terminalIndexedFixture
                  await fixture.write(data)
                  return fixture.input().slice(offset)
                },
                { data: output.data, offset: inputOffset }
              )
              inputOffset += inputs.length
              if (!exited) inputs.forEach(write)
            })
            .catch((error) => {
              rendererError = error
            })
        }
      })
      const processHandle = await processes.start({
        scope,
        workingDirectory: project,
        terminalSourceTheme: source,
        ...dims,
        shell: process.platform === 'win32' ? 'powershell.exe' : '/bin/sh',
        environment: {
          HOME: home,
          USERPROFILE: home,
          CODEX_HOME: home,
          OPENAI_API_KEY: 'local-render-fixture',
          OPENAI_BASE_URL: baseUrl,
          NO_PROXY: '127.0.0.1,localhost',
          ...(!agent && { CLEANCODE_TEST_SWATCHES: JSON.stringify(swatchForegrounds()) })
        },
        ...(agent ? {} : { launchCommand: 'node swatches.mjs' }),
        onOutput: (event) => model.acceptOutput(scope, event.data),
        onExit: () => {
          exited = true
        }
      })
      processId = processHandle.processId
      if (agent) {
        processes.launchForegroundJob({
          generation: 1,
          sessionId: scope.sessionId,
          launchId: name,
          executable: cli!,
          args: ['--no-daemon', '--no-alt-screen', '-C', project],
          workingDirectory: project,
          environment: {},
          onStarted: () => {},
          onExit: () => {
            exited = true
          }
        })
      }
      const waitForRows = (description: string, accept: (rows: string[]) => boolean) =>
        pollUntilState({
          description,
          observe: async () => {
            await queue
            if (rendererError) throw rendererError
            if (exited)
              throw new Error('The test program exited: ' + terminalRows(screen).join('\n'))
            return terminalRows(screen)
          },
          accept,
          timeoutMs: 30000
        })
      let marker = agent ? 'ThemeDraft37' : 'RGB-old'
      const waitForMarker = () =>
        waitForRows('terminal marker ' + marker, (rows) =>
          rows.some((line) => line.includes(marker))
        )
      async function record(theme: Theme, stage: string, startup = false) {
        const { sample } = await pollUntilState({
          description: 'stable terminal frame painted in ' + theme,
          observe: async () => {
            const pending = queue
            await pending
            if (rendererError) throw rendererError
            const sample = await sampleNativeTerminalTheme(
              page,
              screen,
              marker,
              agent ? statusLabels : undefined,
              startup ? 'startup' : agent ? { submitted } : undefined
            )
            // A Codex redraw can move the status line while Electron takes the screenshot.
            return { sample, stable: pending === queue }
          },
          accept: ({ sample, stable }) =>
            stable && sample.colors.ground === canonicalTerminalPalettes[theme].background,
          describeObservation: ({ sample, stable }) =>
            JSON.stringify({ colors: sample.colors, stable }),
          retryObservationErrors: true,
          timeoutMs: 8000
        })
        const file = name + '-' + stage + '.png'
        await writeFile(join(output, file), sample.png)
        frames.push({
          theme,
          file,
          sourceBackground: sample.sourceBackground,
          sourceStatus: sample.sourceStatus,
          fields: sample.fields,
          colors: sample.colors
        })
      }
      async function switchTo(theme: Theme) {
        await page.evaluate((t) => window.terminalIndexedFixture.theme(t), theme)
        await page
          .locator(
            '[data-terminal-projected="' +
              String(theme !== source) +
              '"] [data-terminal-content-ready="true"]'
          )
          .waitFor()
      }
      if (agent) {
        await waitForRows(
          'Codex startup warning with F2 hint and status line',
          (rows) =>
            rows.some((line) => line.includes('f2 to view')) &&
            rows.some(
              (line) =>
                line.toLowerCase().includes(statusLabels.model) &&
                line.endsWith(statusLabels.directory)
            )
        )
        marker = 'Tip:'
        await record(source, 'startup-0', true)
      }
      if (program !== 'calibrate') {
        if (agent) {
          await switchTo(target)
          await record(target, 'startup-1', true)
          await switchTo(source)
          await record(source, 'startup-2', true)
          write('\x1b[200~' + submitted + '\x1b[201~')
          await waitForRows('Codex draft before submission', (rows) =>
            rows.some((line) => line.includes(submitted))
          )
          write('\r')
          await waitForRows('Codex completed the local test turn', (rows) =>
            rows.some((line) => line.includes(reply))
          )
          marker = 'ThemeDraft37'
          write(marker)
        }
        await waitForMarker()
        for (const [i, theme] of ([source, target, source, target, source] as const).entries()) {
          await switchTo(theme)
          await record(theme, String(i))
          if (i === 1) {
            if (agent) {
              write('AfterSwitch')
              marker = 'ThemeDraft37AfterSwitch'
            } else {
              write('new\r')
              marker = 'RGB-new'
            }
            await waitForMarker()
            await record(theme, 'new-output')
          }
          expect(exited).toBe(false)
        }
      }
    } catch (error) {
      failures.push(error)
      await page.screenshot({ path: join(output, name + '-failure.png') }).catch(() => {})
    } finally {
      for (const finish of [
        writeReport,
        () => processes.disposeAll(),
        () => queue,
        () => model.disposeAll(),
        () => observer?.dispose(),
        () => rm(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
      ]) {
        try {
          await finish()
        } catch (error) {
          failures.push(error)
        }
      }
    }
    if (failures.length === 1) throw failures[0]
    if (failures.length > 1)
      throw new AggregateError(failures, `Failed to finish ${name}`, { cause: failures[0] })
    return frames
  }

  it('captures native Codex foregrounds from two independent direct startups', async () => {
    const [light] = await captureSession('calibrate', 'light', 'webgl')
    const [dark] = await captureSession('calibrate', 'dark', 'webgl')
    const palette = capturedCodexPalette(
      process.platform,
      codexVersion,
      dark!.fields!,
      light!.fields!
    )
    const filename = `codex-${process.platform}.json`
    const snapshot = codexPalettePath(process.platform)
    const artifact = join(output, filename)
    await writeFile(artifact, JSON.stringify(palette, null, 2) + '\n')
    if (process.env.CLEANCODE_UPDATE_CODEX_PALETTE === '1') {
      await copyFile(artifact, snapshot)
    } else {
      expect(readNativeCodexPalette(process.platform), 'shipped native Codex sample').toEqual(
        palette
      )
    }
  }, 90000)

  it.each(['dom', 'webgl'] as const)(
    'matches native startup ink and both Codex backgrounds after theme changes using %s',
    async (renderer) => {
      const light = await captureSession('codex', 'light', renderer)
      const dark = await captureSession('codex', 'dark', renderer)
      for (const state of ['startup', 'conversation'] as const)
        await saveNativeThemeComparison(desktop.page, output, renderer, state)
      const native = { light: light[0]!, dark: dark[0]! }
      for (const direct of Object.values(native)) {
        for (const role of codexTextRoles)
          expect(direct.colors.foregrounds![role], direct.file + ': ' + role).toBe(
            direct.fields![role].foreground
          )
      }
      for (const [source, frames] of [
        ['light', light],
        ['dark', dark]
      ] as const) {
        for (const frame of frames.filter((f) => f.fields)) {
          for (const role of codexTextRoles) {
            expect(frame.fields![role].foreground, frame.file + ': raw ' + role).toBe(
              native[source].fields![role].foreground
            )
            const ink = frame.colors.foregrounds![role]
            expect(ink, frame.file + ': empty ' + role).not.toBe(frame.colors.ground)
            expect(ink, frame.file + ': ' + role).toBe(
              native[frame.theme].colors.foregrounds![role]
            )
          }
        }
      }
      const drafts = { light: light.find((f) => !f.fields)!, dark: dark.find((f) => !f.fields)! }
      for (const direct of Object.values(drafts)) {
        for (const field of ['model', 'directory'] as const) {
          expect(direct.sourceStatus?.[field]).toMatchObject({
            foreground: direct.colors[field],
            background: 'default',
            inverse: false,
            dim: false
          })
        }
        expect(
          new Set([direct.colors.ground, direct.colors.composer, direct.colors.submitted]).size
        ).toBe(3)
      }
      for (const field of ['composer', 'submitted', 'model', 'directory'] as const) {
        expect(drafts.light.colors[field]).toBeDefined()
        expect(drafts.dark.colors[field]).toBeDefined()
        expect(drafts.light.colors[field]).not.toBe(drafts.dark.colors[field])
      }
      for (const frame of [...light, ...dark].filter((f) => !f.fields)) {
        expect(frame.colors, frame.file).toEqual(drafts[frame.theme].colors)
      }
    },
    150000
  )
  it.each(['dom', 'webgl'] as const)(
    'preserves explicit foreground and background from a separate program using %s',
    async (renderer) => {
      for (const source of ['light', 'dark'] as const) {
        const frames = await captureSession('program', source, renderer)
        for (const frame of frames)
          expect(frame.colors, frame.file).toMatchObject({
            foreground: '#d97520',
            background: '#24959c',
            lightCollision: '#e8eaeb',
            darkCollision: '#3a3d40',
            sampledForegrounds: swatchForegrounds()
          })
      }
      await saveNativeThemeComparison(desktop.page, output, renderer, 'program')
    },
    120000
  )
})
