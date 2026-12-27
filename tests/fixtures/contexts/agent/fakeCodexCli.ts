import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { installIsolatedTerminalShell } from '../../e2eTerminalShell'

const execFileAsync = promisify(execFile)

export interface FakeCodexCliFixture {
  readonly binDirectory: string
  readonly executablePath: string
  readonly reportPath: string
  readonly savedThreadsPath: string
  readonly sessionId: string
  readonly shellPath: string
  readonly switchSessionId: string
}

export interface FakeCodexCliReport {
  readonly args: readonly string[]
  readonly cursor?: string | null
  readonly cwd: string
  readonly exitReason?: 'interrupt' | 'quit' | 'signal'
  readonly kind:
    | 'app-server'
    | 'app-server-request'
    | 'color-query-response'
    | 'color-query-timeout'
    | 'diagram-created'
    | 'diagram-failed'
    | 'draw'
    | 'exit'
    | 'hook-error'
    | 'inspection'
    | 'image-attachment'
    | 'prompt-input'
    | 'resume'
    | 'session'
    | 'session-end-hook'
    | 'unexpected-color-response-input'
  readonly pid: number
  readonly inputBase64?: string
  readonly imagePath?: string
  readonly method?: string
  readonly sessionEndHookTrusted?: boolean
  readonly sessionId?: string
  readonly sourceTheme?: 'dark' | 'light'
}

export async function installFakeCodexCli(appStateDirectory: string): Promise<FakeCodexCliFixture> {
  const fixtureDirectory = join(appStateDirectory, 'fake-codex-cli')
  const binDirectory = join(fixtureDirectory, 'bin')
  const executablePath = join(binDirectory, process.platform === 'win32' ? 'codex.cmd' : 'codex')
  const reportPath = join(fixtureDirectory, 'reports.jsonl')
  const savedThreadsPath = `${reportPath}.threads.json`
  const packageDirectory = join(binDirectory, 'node_modules', '@openai', 'codex')
  const programPath =
    process.platform === 'win32'
      ? join(packageDirectory, 'bin', 'codex.js')
      : join(fixtureDirectory, 'codex.mjs')
  const sessionId = randomUUID()
  const switchSessionId = randomUUID()

  await mkdir(binDirectory, { recursive: true })
  const shellPath = await installIsolatedTerminalShell(fixtureDirectory)
  await writeFile(savedThreadsPath, JSON.stringify([sessionId, switchSessionId]), 'utf8')
  if (process.platform === 'win32') {
    await mkdir(join(packageDirectory, 'bin'), { recursive: true })
    await writeFile(
      join(packageDirectory, 'package.json'),
      JSON.stringify({
        name: '@openai/codex',
        type: 'module',
        bin: { codex: 'bin/codex.js' }
      })
    )
  }
  await writeFile(programPath, createFakeCodexProgram(), 'utf8')
  if (process.platform === 'win32') {
    await Promise.all([
      writeFile(executablePath, createWindowsCmdLauncher(), 'utf8'),
      writeFile(
        join(binDirectory, 'codex.ps1'),
        createWindowsPowerShellLauncher(programPath),
        'utf8'
      )
    ])
  } else {
    await writeFile(executablePath, createPosixNodeCliLauncher(programPath), 'utf8')
    await chmod(executablePath, 0o755)
  }

  // Probe the installed npm entry point directly on Windows. The application exercises
  // the Windows launchers during discovery and session startup.
  const { stdout } = await execFileAsync(
    process.platform === 'win32' ? process.execPath : executablePath,
    process.platform === 'win32' ? [programPath, '--version'] : ['--version'],
    { timeout: 10_000 }
  ).catch((error: Error & { killed?: boolean; signal?: string; stderr?: string }) => {
    throw new Error(
      `Fake Codex first launch failed: killed=${Boolean(error.killed)}; ` +
        `signal=${error.signal ?? 'none'}; stderr=${error.stderr ?? ''}`,
      { cause: error }
    )
  })
  if (stdout.trim() !== 'codex-cli fake-e2e') {
    throw new Error(`Fake Codex CLI returned an unexpected version: ${JSON.stringify(stdout)}`)
  }

  return {
    binDirectory,
    executablePath,
    reportPath,
    savedThreadsPath,
    sessionId,
    shellPath,
    switchSessionId
  }
}

export async function readFakeCodexCliReports(
  reportPath: string
): Promise<readonly FakeCodexCliReport[]> {
  try {
    const contents = await readFile(reportPath, 'utf8')

    return (
      contents
        .split('\n')
        // A concurrent append may expose the final record before its newline is written.
        .slice(0, -1)
        .filter(Boolean)
        .map((line) => JSON.parse(line) as FakeCodexCliReport)
    )
  } catch (error) {
    if (isMissingFileError(error)) {
      return []
    }

    throw error
  }
}

function createFakeCodexProgram(): string {
  return `import { spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'

const CSI = '\\x1b['
const OSC = '\\x1b]'
const ST = '\\x1b\\\\'
const args = process.argv.slice(2)
const cwd = process.cwd()
const reportPath = process.env.CLEANCODE_FAKE_CODEX_REPORT_PATH
const promptCapture = process.env.CLEANCODE_FAKE_CODEX_CAPTURE_PROMPT
const configs = args.flatMap((argument, index) =>
  argument === '--config' && typeof args[index + 1] === 'string' ? [args[index + 1]] : []
)
const sessionEndConfiguration = configs.find((value) => value.startsWith('hooks.SessionEnd='))
const hookKey = '/<session-flags>/config.toml:session_end:0:0'
const hookHash = 'sha256:cleancode-fake-codex-session-end'
const hookCommand = sessionEndConfiguration
  ? readConfigurationString(
      sessionEndConfiguration,
      process.platform === 'win32' ? 'commandWindows=' : 'command='
    )
  : null
const sessionEndHookTrusted = Boolean(
  hookCommand && configs.some(isPreciseSessionEndTrustConfiguration)
)
const terminalTitleConfigured = configs.some(
  (configuration) =>
    configuration === 'tui.terminal_title=["thread-title","thread-id"]' ||
    configuration === "tui.terminal_title=['thread-title','thread-id']"
)
const resumeIndex = args.indexOf('resume')
let activeSessionId =
  resumeIndex >= 0 ? args[resumeIndex + 1] : process.env.CLEANCODE_FAKE_CODEX_SESSION_ID
const initialSessionId = activeSessionId
let commandInput = ''
let pasteBuffer = ''
let attachmentCount = 0
let colorQueryProbeBuffer = ''
let colorQueryProbeState = 'idle'
let colorQueryProbeTimer = null
let terminalResponseBuffer = ''
let sourceTheme = null

function report(kind, details = {}) {
  if (!reportPath) return
  const entry = { args, cwd, kind, pid: process.pid, ...details }
  if (sourceTheme) entry.sourceTheme = sourceTheme
  appendFileSync(
    reportPath,
    JSON.stringify(entry) + '\\n'
  )
}

if (args.includes('--version')) {
  report('inspection')
  process.stdout.write('codex-cli fake-e2e\\n')
  process.exit(0)
}

if (args.includes('--help')) {
  process.stdout.write('Simulated CLI without native queue transport\\n')
  process.exit(0)
}

if (args.includes('app-server')) {
  report('app-server')
  let protocolInput = ''
  process.stdin.setEncoding('utf8')
  process.stdin.resume()
  process.stdin.on('data', (chunk) => {
    protocolInput += chunk
    let newlineIndex = protocolInput.indexOf('\\n')
    while (newlineIndex >= 0) {
      const line = protocolInput.slice(0, newlineIndex).trim()
      protocolInput = protocolInput.slice(newlineIndex + 1)
      if (line) handleAppServerRequest(line)
      newlineIndex = protocolInput.indexOf('\\n')
    }
  })
} else {
  startSession()
  if (process.env.CLEANCODE_FAKE_PEER_MODULE) {
    void import(process.env.CLEANCODE_FAKE_PEER_MODULE).then((scenario) => scenario.runPeerScenario('codex', args))
  }
}

function handleAppServerRequest(line) {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return
  }
  report('app-server-request', {
    method: request.method,
    cursor: request.params?.cursor ?? null
  })
  if (request.method === 'initialize') {
    writeProtocolResponse(request.id, { userAgent: 'codex-cli fake-e2e' })
    return
  }
  if (request.method === 'thread/list') {
    const archived = request.params?.archived === true
    const cursor = request.params?.cursor
    const firstPage = cursor !== 'switch-session'
    writeProtocolResponse(request.id, {
      data: archived
        ? []
        : [
            {
              id: firstPage
                ? process.env.CLEANCODE_FAKE_CODEX_SESSION_ID
                : process.env.CLEANCODE_FAKE_CODEX_SWITCH_SESSION_ID
            }
          ],
      nextCursor: archived || !firstPage ? null : 'switch-session'
    })
    return
  }
  if (request.method === 'thread/read') {
    const threadId = request.params?.threadId
    const savedThreads = JSON.parse(readFileSync(reportPath + '.threads.json', 'utf8'))
    if (savedThreads.includes(threadId)) {
      writeProtocolResponse(request.id, { thread: { id: threadId } })
    } else {
      process.stdout.write(JSON.stringify({ id: request.id, error: {
        code: -32600, message: 'thread not loaded: ' + threadId
      } }) + '\\n')
    }
    return
  }
  if (request.method !== 'hooks/list') return
  writeProtocolResponse(request.id, {
    data: [
      {
        cwd,
        hooks: hookCommand
          ? [
              {
                command: hookCommand,
                currentHash: hookHash,
                eventName: 'sessionEnd',
                handlerType: 'command',
                isManaged: false,
                key: hookKey,
                source: 'sessionFlags'
              }
            ]
          : []
      }
    ]
  })
}

function writeProtocolResponse(id, result) {
  process.stdout.write(JSON.stringify({ id, result }) + '\\n')
}

function readConfigurationString(configuration, key) {
  const keyIndex = configuration.indexOf(key)
  if (keyIndex < 0) return null
  const valueStart = keyIndex + key.length
  if (configuration[valueStart] === "'") {
    const valueEnd = configuration.indexOf("'", valueStart + 1)
    return valueEnd < 0 ? null : configuration.slice(valueStart + 1, valueEnd)
  }
  if (configuration[valueStart] !== '"') return null

  let escaped = false
  for (let index = valueStart + 1; index < configuration.length; index += 1) {
    const character = configuration[index]
    if (escaped) {
      escaped = false
      continue
    }
    if (character === '\\\\') {
      escaped = true
      continue
    }
    if (character !== '"') continue
    try {
      return JSON.parse(configuration.slice(valueStart, index + 1))
    } catch {
      return null
    }
  }
  return null
}

function isPreciseSessionEndTrustConfiguration(configuration) {
  const prefix = 'hooks.state={'
  if (!configuration.startsWith(prefix) || !configuration.endsWith('}}')) return false
  const configuredKey = readConfigurationString(configuration, prefix)
  const configuredHash = readConfigurationString(configuration, 'trusted_hash=')
  return configuredKey === hookKey && configuredHash === hookHash
}

function draw() {
  if (!sourceTheme) return
  const columns = Math.max(2, process.stdout.columns || 80)
  const rows = Math.max(2, process.stdout.rows || 24)
  const foreground = sourceTheme === 'light' ? '0;0;0' : '255;255;255'
  const blankRow = ' '.repeat(columns - 1)
  let output = CSI + '?25l'

  for (let row = 1; row <= rows; row += 1) {
    output += CSI + row + ';1H' + CSI + '49m' + blankRow
  }

  output +=
    CSI +
    '1;1H' +
    CSI +
    '38;2;' +
    foreground +
    'm' +
    'CC_E2E_CODEX_READY:' +
    sourceTheme +
    ':' +
    process.pid +
    CSI +
    '0m'
  if (process.env.CLEANCODE_FAKE_CODEX_FILE_PATHS === '1') {
    const uri = pathToFileURL(join(cwd, 'test results', 'home.png')).href
    output += CSI + '3;1H' + 'Viewed image ' + OSC + '8;;' + uri + ST + 'home.png' + OSC + '8;;' + ST
    output += CSI + '4;1H' + './home.ts:2'
  }
  if (process.env.CLEANCODE_FAKE_CODEX_RASTER === '1') {
    for (let row = 2; row <= Math.min(rows, 8); row++) {
      output += CSI + row + ';1H' + CSI + '38;2;' + foreground + 'm' + 'MW'.repeat(Math.floor((columns - 1) / 2)) + CSI + '0m'
    }
  }
  output += (CSI + '2;1H').repeat(process.platform === 'win32' ? 128 : 1_600)
  process.stdout.write(output)
  report('draw')
}

function publishTerminalTitle(renamed = false) {
  if (!terminalTitleConfigured || !activeSessionId) return
  const threadTitle = renamed ? 'renamed thread | containing separator' : activeSessionId
  process.stdout.write(
    OSC + '0;' + threadTitle + ' | ' + activeSessionId.slice(0, 29) + '...' + '\\x07'
  )
}

function adoptReportedBackground() {
  if (sourceTheme) return
  const responsePrefix = OSC + '11;rgb:'
  const responseStart = terminalResponseBuffer.indexOf(responsePrefix)
  if (responseStart < 0) return
  const payloadStart = responseStart + responsePrefix.length
  const belIndex = terminalResponseBuffer.indexOf('\\x07', payloadStart)
  const stIndex = terminalResponseBuffer.indexOf(ST, payloadStart)
  const responseEnd = [belIndex, stIndex]
    .filter((index) => index >= 0)
    .sort((left, right) => left - right)[0]
  if (responseEnd === undefined) return

  const channels = terminalResponseBuffer.slice(payloadStart, responseEnd).split('/')
  if (channels.length !== 3 || channels.some((channel) => !/^[0-9a-f]{1,4}$/i.test(channel))) {
    return
  }

  const normalizedChannels = channels.map(
    (channel) => Number.parseInt(channel, 16) / (16 ** channel.length - 1)
  )
  const luminance =
    0.2126 * normalizedChannels[0] +
    0.7152 * normalizedChannels[1] +
    0.0722 * normalizedChannels[2]
  sourceTheme = luminance >= 0.5 ? 'light' : 'dark'
  commandInput = ''
  report('session', { sessionEndHookTrusted, sessionId: activeSessionId })
  draw()
}

function beginColorQueryProbe() {
  if (colorQueryProbeState !== 'idle') return
  colorQueryProbeBuffer = ''
  colorQueryProbeState = 'awaiting'
  // This is a failure deadline; the E2E keeps the view offscreen until the response.
  // Host scheduling latency is not the protocol oracle.
  colorQueryProbeTimer = setTimeout(() => {
    colorQueryProbeTimer = null
    if (colorQueryProbeState !== 'awaiting') return
    colorQueryProbeState = 'timed-out'
    report('color-query-timeout')
  }, 5_000)
  process.stdout.write(OSC + '10;?' + ST + OSC + '11;?' + ST)
}

function handleColorQueryProbeInput(input) {
  if (colorQueryProbeState === 'idle') return false
  colorQueryProbeBuffer = (colorQueryProbeBuffer + input).slice(-4096)
  if (!hasCompleteColorResponse(colorQueryProbeBuffer, 11)) {
    return colorQueryProbeState === 'awaiting'
  }

  if (colorQueryProbeState === 'awaiting') {
    clearTimeout(colorQueryProbeTimer)
    colorQueryProbeTimer = null
    colorQueryProbeState = 'completed'
    colorQueryProbeBuffer = ''
    report('color-query-response')
    return true
  }

  colorQueryProbeBuffer = ''
  report('unexpected-color-response-input')
  return false
}

function hasCompleteColorResponse(buffer, code) {
  const payloadStart = buffer.indexOf(OSC + code + ';rgb:')
  if (payloadStart < 0) return false
  return buffer.indexOf('\\x07', payloadStart) >= 0 || buffer.indexOf(ST, payloadStart) >= 0
}

let exiting = false
function exitWithoutSessionEnd(exitReason) {
  if (exiting) return
  exiting = true
  report('exit', { exitReason, sessionId: activeSessionId })
  process.stdout.write(CSI + '0m' + CSI + '?25h')
  process.exit(0)
}

async function exitThroughSessionEnd() {
  if (exiting) return
  exiting = true
  const published = await publishSessionEnd(activeSessionId)
  if (!published && activeSessionId && sessionEndHookTrusted) {
    report('hook-error', { sessionId: activeSessionId })
  }
  if (initialSessionId && initialSessionId !== activeSessionId) {
    await publishSessionEnd(initialSessionId)
  }
  report('exit', { exitReason: 'quit', sessionId: activeSessionId })
  process.stdout.write(CSI + '0m' + CSI + '?25h')
  process.exit(0)
}

async function publishSessionEnd(sessionId) {
  if (!sessionId || !hookCommand || !sessionEndHookTrusted) return false
  const payload = JSON.stringify({
    cwd,
    hook_event_name: 'SessionEnd',
    reason: 'other',
    session_id: sessionId,
    transcript_path: ''
  })

  return new Promise((resolve) => {
    const child = spawn(hookCommand, {
      env: process.env,
      shell: true,
      stdio: ['pipe', 'ignore', 'ignore'],
      windowsHide: true
    })
    let settled = false
    // Match the configured SessionEnd timeout, including cold Windows shell startup.
    const timeout = setTimeout(() => finish(false), 3_000)
    const finish = (published) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      if (!child.killed) child.kill()
      if (published) report('session-end-hook', { sessionId })
      resolve(published)
    }

    child.once('error', () => finish(false))
    child.once('exit', (code) => finish(code === 0))
    child.stdin.on('error', () => finish(false))
    child.stdin.end(payload)
  })
}

// Exercise the same local HTTP client configuration as the installed CLI, without logging credentials.
async function drawDiagram() {
  const config = configs.find(value => value.startsWith('mcp_servers.cleancode='))
  const url = readConfigurationString(config, 'url=')
  const token = process.env.CLEANCODE_MCP_TOKEN
  if (!token || new URL(url).hostname !== '127.0.0.1') throw Error()
  const send = async (message) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      redirect: 'error',
      body: JSON.stringify({jsonrpc:'2.0',...message})
    })
    if(!response.ok)throw Error()
    return message.id ? response.json() : undefined
  }
  await send({id:1,method:'initialize'})
  await send({method:'notifications/initialized'})
  const input = {
    title: 'Storage path',
    nodes: [{
      id: 'save', label: 'Save document', shape:'database',status:'implemented',
      source: {path:'store.ts',symbol:'saveDocument',line:2,endLine:4,focus:{line:3}}
    }]
  }
  const result = await send({id:2,method:'tools/call',params:{
    name:'canvas_create',arguments:{action:'create_diagram',input}
  }})
  if(result.result?.isError!==false) throw Error()
  report('diagram-created')
}

function handleTerminalInput(data) {
  if (promptCapture === '1' || promptCapture === 'text') {
    report('prompt-input', { inputBase64: data.toString('base64') })
  }
  if (promptCapture === '1') {
    // Only a complete, standalone file paste is a native image. Text containing a path is plain text.
    pasteBuffer += data.toString('utf8')
    const start = CSI + '200~'
    const end = CSI + '201~'
    for (let at = pasteBuffer.indexOf(end); at >= 0; at = pasteBuffer.indexOf(end)) {
      const from = pasteBuffer.indexOf(start)
      const value = pasteBuffer.slice(from + start.length, at)
      pasteBuffer = pasteBuffer.slice(at + end.length)
      if (from < 0 || !/^(['"])(.*)\\1$/.test(value)) continue
      const imagePath = value.slice(1, -1)
      if (!/\\.(png|gif)$/i.test(imagePath) || !readFileSync(imagePath).length) continue
      report('image-attachment', { imagePath })
      attachmentCount++
      process.stdout.write(CSI + '12;1H' + CSI + '2K' + '[Image #' + attachmentCount + '] ')
    }
  }
  if (data.includes(3)) {
    exitWithoutSessionEnd('interrupt')
    return
  }
  const input = data.toString('latin1')
  if (handleColorQueryProbeInput(input)) return
  if (!sourceTheme) {
    terminalResponseBuffer = (terminalResponseBuffer + input).slice(-4096)
    adoptReportedBackground()
    return
  }

  for (const byte of data) {
    if (byte === 21) {
      commandInput = ''
      continue
    }
    if (byte === 13 || byte === 10) {
      const command = commandInput.trim()
      commandInput = ''
      if (command === '/resume') {
        activeSessionId = process.env.CLEANCODE_FAKE_CODEX_SWITCH_SESSION_ID
        report('resume', { sessionId: activeSessionId })
        publishTerminalTitle(true)
      } else if (command === '/quit') {
        void exitThroughSessionEnd()
      } else if (command === '/diagram' && promptCapture==='text') {
        void drawDiagram().catch(()=>report('diagram-failed'))
      } else if (command === '/color-query') {
        beginColorQueryProbe()
      }
      continue
    }
    commandInput += String.fromCharCode(byte)
  }
}

function startSession() {
  if (promptCapture === '1') process.stdout.write(CSI + '?2004h')
  if (promptCapture === 'text') process.stdout.write(CSI + '?2004l')
  process.stdin.setRawMode?.(true)
  process.stdin.resume()
  process.stdout.on('resize', draw)
  process.stdin.on('data', handleTerminalInput)
  process.on('SIGHUP', () => exitWithoutSessionEnd('signal'))
  process.on('SIGINT', () => exitWithoutSessionEnd('signal'))
  process.on('SIGTERM', () => exitWithoutSessionEnd('signal'))
  const colorFgBg = process.env.COLORFGBG
  if (process.platform === 'win32' && colorFgBg === '0;15') {
    sourceTheme = 'light'
  } else if (process.platform === 'win32' && colorFgBg === '15;0') {
    sourceTheme = 'dark'
  }

  if (sourceTheme) {
    report('session', { sessionEndHookTrusted, sessionId: activeSessionId })
    draw()
    publishTerminalTitle()
  } else {
    process.stdout.write(OSC + '11;?' + '\\x07')
  }
}
`
}

// Match the ordinary npm installation layout so relay probes use Node directly.
// Custom PowerShell wrappers remain covered by the native-message integration tests.
function createWindowsCmdLauncher(): string {
  return String.raw`@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0

IF EXIST "%dp0%\node.exe" (
  SET "_prog=%dp0%\node.exe"
) ELSE (
  SET "_prog=node"
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & set PATHEXT=%PATHEXT:;.JS;=;% & "%_prog%"  "%dp0%\node_modules\@openai\codex\bin\codex.js" %*
`.replaceAll('\n', '\r\n')
}

function createWindowsPowerShellLauncher(programPath: string): string {
  return `if ($args[0] -eq '--version') { Write-Output 'codex-cli fake-e2e'; exit 0 }\n& ${quotePowerShellWord(process.execPath)} ${quotePowerShellWord(programPath)} @args\nexit $LASTEXITCODE\n`
}

function createPosixNodeCliLauncher(programPath: string): string {
  // Discovery probes the whole catalog concurrently. Keep the fixed version response
  // independent of Node cold-start contention; session/app-server still run real processes.
  return `#!/bin/sh\nif [ "$1" = "--version" ]; then\n  printf '%s\\n' 'codex-cli fake-e2e'\n  exit 0\nfi\nexec ${quotePosixWord(process.execPath)} ${quotePosixWord(programPath)} "$@"\n`
}

function quotePosixWord(value: string): string {
  return `'${value.replaceAll("'", "'\"'\"'")}'`
}

function quotePowerShellWord(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
