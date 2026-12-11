// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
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
import { useTerminalPresentationWindow } from '../../../support/terminalPresentationWindow'

const cli = process.env.CLEANCODE_REAL_CODEX_BINARY
const claudeCli = process.env.CLEANCODE_REAL_CLAUDE_BINARY
const require = createRequire(import.meta.url)
const { Terminal: OutputObserver } = require('@xterm/headless') as { Terminal: typeof Terminal }
const output = resolve('test-results/native-terminal-roundtrip/ci')
const labels = { model: 'gpt-6-astra', directory: 'theme-check', submitted: 'ThemeMessage24' }
const reply = 'Theme reply received.'
type Theme = 'light' | 'dark'
type Renderer = 'webgl' | 'dom'
type Program = 'codex' | 'claude' | 'program'
type Frame = Omit<Awaited<ReturnType<typeof sampleNativeTerminalTheme>>, 'png'> & {
  theme: Theme
  file: string
}

describe.skipIf(!cli)('real CLI theme round trips', () => {
  // A developer or CI shell can explicitly request monochrome output for its own commands.
  let codexVersion: string
  let claudeVersion: string | undefined
  let activeModel: HeadlessTerminalModelAdapter | undefined
  let deliveredTheme: Theme | undefined
  let baseUrl: string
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
    if (claudeCli)
      claudeVersion = execFileSync(claudeCli, ['--version'], { encoding: 'utf8' }).trim()
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a loopback TCP port')
    baseUrl = 'http://127.0.0.1:' + address.port + '/v1'
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    if (server.listening) await server[Symbol.asyncDispose]()
  })
  const desktop = useTerminalPresentationWindow()
  beforeAll(async () => {
    await desktop.page.exposeFunction('sendTestTerminalTheme', ({ theme }: { theme: Theme }) => {
      deliveredTheme = theme
      activeModel?.setDisplayTheme(theme)
    })
    await desktop.page.addInitScript(() => {
      Object.defineProperty(window, 'cleancode', {
        value: {
          updateTerminalDisplayTheme: Reflect.get(window, 'sendTestTerminalTheme')
        }
      })
    })
  })
  const codex = new CodexAgentProviderContribution()
  async function captureSession(program: Program, source: Theme, renderer: Renderer) {
    const agent = program !== 'program'
    const isCodex = program === 'codex'
    const isClaude = program === 'claude'
    const target: Theme = source === 'light' ? 'dark' : 'light'
    const page = desktop.page
    const temp = await realpath(await mkdtemp(join(tmpdir(), 'cc-colors-')))
    const project = join(temp, labels.directory)
    const home = join(temp, 'codex')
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
    activeModel = model
    deliveredTheme = undefined
    const themeReplies: { theme: Theme; reply: string }[] = []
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
        codex: codexVersion,
        claude: claudeVersion
      }
      await writeFile(
        join(output, name + '.json'),
        JSON.stringify(
          {
            environment,
            program,
            renderer,
            source,
            processId,
            dimensions,
            frames,
            rows,
            themeReplies
          },
          null,
          2
        )
      )
    }
    try {
      await mkdir(project)
      await mkdir(home)
      await mkdir(output, { recursive: true })
      if (isClaude) {
        await writeFile(
          join(home, '.claude.json'),
          JSON.stringify({
            hasCompletedOnboarding: true,
            theme: 'auto',
            numStartups: 5,
            projects: { [project.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } }
          })
        )
        await writeFile(join(home, 'settings.json'), JSON.stringify({ theme: 'auto' }))
      }
      await writeFile(
        join(home, 'config.toml'),
        [
          'check_for_update_on_startup = false',
          'model = ' + JSON.stringify(labels.model),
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
      await copyFile(
        resolve('tests/fixtures/contexts/run/terminalThemeSwatches.mjs'),
        join(project, 'swatches.mjs')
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
        isCodex ? codex.descriptor.terminalColorPairs : []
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
        onQueryResponse: (response) => {
          if (
            ['\x1b]10;rgb:', '\x1b]11;rgb:', '\x1b[?997;', '\x1b[?2031;'].some((prefix) =>
              response.startsWith(prefix)
            )
          )
            themeReplies.push({ theme: deliveredTheme ?? source, reply: response })
          write(response)
        },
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
          ...(isClaude
            ? {
                CLAUDE_CONFIG_DIR: home,
                CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
                DISABLE_AUTOUPDATER: '1',
                ANTHROPIC_BASE_URL: baseUrl.replace(/\/v1$/, ''),
                ANTHROPIC_AUTH_TOKEN: 'local-render-fixture'
              }
            : {}),
          NO_PROXY: '127.0.0.1,localhost'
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
          executable: isClaude ? claudeCli! : cli!,
          args: isClaude
            ? ['--model', 'sonnet']
            : ['--no-daemon', '--no-alt-screen', '-C', project],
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
      if (isCodex) {
        await waitForRows(
          'real Codex composer and model',
          (rows) =>
            rows.some((line) => line.includes('›') || line.includes('❯')) &&
            rows.some(
              (line) => line.toLowerCase().includes(labels.model) && line.endsWith(labels.directory)
            )
        )
        write('\x1b[200~' + labels.submitted + '\x1b[201~')
        await waitForRows('Codex draft before submission', (rows) =>
          rows.some((line) => line.includes(labels.submitted))
        )
        write('\r')
        await waitForRows('Codex completed the local test turn', (rows) =>
          rows.some((line) => line.includes(reply))
        )
        write('ThemeDraft37')
      }
      if (isClaude) {
        await waitForRows(
          'real Claude Code composer',
          (rows) =>
            rows.some((line) => line.includes('❯')) &&
            rows.some((line) => /Claude Code|for shortcuts/i.test(line))
        )
        write('ThemeDraft37')
      }
      let marker = agent ? 'ThemeDraft37' : 'RGB-old'
      const waitForMarker = () =>
        waitForRows('terminal marker ' + marker, (rows) =>
          rows.some((line) => line.includes(marker))
        )
      await waitForMarker()
      async function record(theme: Theme, stage: string) {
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
              isCodex ? labels : isClaude ? 'claude' : undefined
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
        const { png, ...measurements } = sample
        await writeFile(join(output, file), png)
        frames.push({ theme, file, ...measurements })
      }
      for (const [i, theme] of ([source, target, source, target, source] as const).entries()) {
        await page.evaluate((t) => window.terminalIndexedFixture.theme(t), theme)
        await pollUntilState({
          description: 'display theme delivered to Run',
          observe: () => deliveredTheme,
          accept: (current) => current === theme,
          timeoutMs: 5000
        })
        await page
          .locator(
            '[data-terminal-projected="' +
              String(theme !== source) +
              '"] [data-terminal-content-ready="true"]'
          )
          .waitFor()
        if (agent && i > 0) {
          write('x')
          await waitForRows('CLI edited the draft after the theme change', (rows) =>
            rows.some((line) => line.includes(marker + 'x'))
          )
          write('\x7f')
          await waitForRows('CLI repainted the original draft', (rows) =>
            rows.some((line) => line.includes(marker) && !line.includes(marker + 'x'))
          )
        }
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
    } catch (error) {
      failures.push(error)
      await page.screenshot({ path: join(output, name + '-failure.png') }).catch(() => {})
    } finally {
      activeModel = undefined
      for (const finish of [
        writeReport,
        () => processes.disposeAll(),
        () => queue,
        () => model.disposeAll(),
        () => observer?.dispose(),
        () => rm(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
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

  it.each(['dom', 'webgl'] as const)(
    'rethemes Codex backgrounds and preserves CLI status colors using %s',
    async (renderer) => {
      const light = await captureSession('codex', 'light', renderer)
      const dark = await captureSession('codex', 'dark', renderer)
      const native = { light: light[0]!.colors, dark: dark[0]!.colors }
      for (const field of ['composer', 'submitted'] as const) {
        expect(native.light[field]).toBeDefined()
        expect(native.dark[field]).toBeDefined()
        expect(native.light[field]).not.toBe(native.dark[field])
      }
      for (const direct of [light[0]!, dark[0]!]) {
        expect(direct.colors.composer).toBe(direct.sourceBackground)
        expect(direct.colors.submitted).toBe(direct.sourceSubmittedBackground)
        expect(
          new Set([direct.colors.ground, direct.colors.composer, direct.colors.submitted]).size
        ).toBe(3)
      }
      for (const frame of [...light, ...dark]) {
        expect(frame.colors.ground, frame.file).toBe(native[frame.theme].ground)
        expect(frame.colors.composer, frame.file).toBe(native[frame.theme].composer)
        expect(frame.colors.submitted, frame.file).toBe(native[frame.theme].submitted)
        for (const field of ['model', 'directory'] as const) {
          const cell = frame.sourceStatus?.[field]
          expect(cell, frame.file).toMatchObject({
            background: 'default',
            inverse: false,
            dim: false
          })
          expect(frame.colors[field], frame.file).toBe(cell?.foreground)
        }
      }
    },
    150000
  )
  it.skipIf(!claudeCli).each(['dom', 'webgl'] as const)(
    'compares real Claude Code Auto with direct starts using %s',
    async (renderer) => {
      const light = await captureSession('claude', 'light', renderer)
      const dark = await captureSession('claude', 'dark', renderer)
      const direct = { light: light[0]!.colors, dark: dark[0]!.colors }
      for (const field of ['ground', 'title', 'secondary', 'draft'] as const) {
        expect(direct.light[field]).toMatch(/^#[a-f\d]{6}$/)
        expect(direct.dark[field]).toMatch(/^#[a-f\d]{6}$/)
      }
      for (const frame of [...light, ...dark])
        expect(frame.colors, frame.file).toEqual(direct[frame.theme])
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
            lightModel: '#786e59',
            lightDirectory: '#5b7759',
            darkModel: '#f6e2b7',
            darkDirectory: '#abdfa7'
          })
      }
    },
    120000
  )
})
