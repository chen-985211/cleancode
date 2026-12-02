import { execFile, type ChildProcess } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

import type { ElectronApplication, Page } from 'playwright'

import { withE2eDeadline } from './e2eLifecycle'

interface ApplicationDiagnostics {
  readonly processOutput: string[]
  readonly rendererOutput: string[]
  tracingActive: boolean
}

interface DiagnosticWorkbench {
  readonly appStateDirectory: string
  readonly projectDirectory: string
  readonly registryDirectory: string
}

const e2eArtifactDirectory = join(process.cwd(), 'test-results', 'e2e')
const e2eDiagnosticOperationTimeoutMs = 5_000
const applicationDiagnostics = new WeakMap<ElectronApplication, ApplicationDiagnostics>()
const shutdownDiagnostics = new WeakMap<ElectronApplication, () => Promise<void>>()

export async function observeE2eShutdown(electronApp: ElectronApplication): Promise<void> {
  if (process.env.CLEANCODE_E2E_SHUTDOWN_DIAGNOSTICS !== '1') return
  const launcherPid = electronApp.process().pid
  const mainPid = await electronApp
    .evaluate(({ app, BrowserWindow }) => {
      const report = (event: string) => {
        const resources = process.getActiveResourcesInfo()
        process.stderr.write(
          `[e2e-shutdown] ${JSON.stringify({
            event,
            pid: process.pid,
            at: Date.now(),
            windows: BrowserWindow.getAllWindows().length,
            childProcesses: resources.filter((kind) => kind === 'ProcessWrap').length,
            pipes: resources.filter((kind) => kind === 'PipeWrap').length,
            fileRequests: resources.filter((kind) => kind.startsWith('FSReq')).length
          })}\n`
        )
      }
      report('launch-observed')
      app.on('before-quit', () => report('before-quit'))
      app.on('will-quit', () => report('will-quit'))
      app.on('quit', () => report('quit'))
      return process.pid
    })
    .catch(() => undefined)
  shutdownDiagnostics.set(electronApp, async () => {
    if (!launcherPid || !mainPid) return
    const processes = [launcherPid, mainPid].map((pid) => {
      try {
        return { pid, alive: process.kill(pid, 0) }
      } catch (error) {
        return { pid, error: (error as NodeJS.ErrnoException).code ?? String(error) }
      }
    })
    const { stdout, stderr } = await promisify(execFile)(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        [
          `$owners = @(${launcherPid},${mainPid})`,
          'Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -in $owners -or $_.ParentProcessId -in $owners } |',
          'Select-Object -First 20 ProcessId,ParentProcessId,Name,CreationDate,ThreadCount,@{ Name = "ProviderVersionProbe"; Expression = {',
          '  if ($_.Name -eq "powershell.exe" -and $_.CommandLine -match \'-EncodedCommand\\s+"?([A-Za-z0-9+/=]+)\') {',
          '    $scriptText = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($Matches[1]))',
          '    return $scriptText.Contains("CLEANCODE_PROVIDER_CLI_NOT_FOUND")',
          '  }',
          '  return $false',
          '} } | ConvertTo-Json -Compress'
        ].join('\n')
      ],
      { timeout: 3_000, maxBuffer: 32_768 }
    ).catch((error: unknown) => ({ stdout: '', stderr: String(error) }))
    console.error(
      '[e2e-shutdown-timeout]',
      JSON.stringify({
        launcherPid,
        mainPid,
        processes,
        stdout,
        stderr,
        mainThreadStack: await readWindowsMainThreadStack(mainPid)
      })
    )
  })
}

async function readWindowsMainThreadStack(pid: number): Promise<readonly string[]> {
  const programFiles = process.env['ProgramFiles(x86)']
  if (!programFiles) return []
  const debuggerPath = join(programFiles, 'Windows Kits', '10', 'Debuggers', 'x64', 'cdb.exe')
  // Keep only module/symbol names from the main thread, without arguments or a memory dump.
  const result = await promisify(execFile)(
    debuggerPath,
    ['-pv', '-p', String(pid), '-y', '.', '-c', '~0kn 12; q'],
    { timeout: 3_000, maxBuffer: 65_536, windowsHide: true }
  ).catch(() => undefined)
  return (result?.stdout ?? '').split(/\r?\n/).flatMap((line) => {
    const frame = /^\s*[\da-f]+\s+[\da-f\x60]+\s+[\da-f\x60]+\s+(\S+)/i.exec(line)
    return frame ? [frame[1]!] : []
  })
}

export async function captureE2eShutdownFailure(electronApp: ElectronApplication): Promise<void> {
  await shutdownDiagnostics.get(electronApp)?.()
}

export function initializeE2eDiagnostics(electronApp: ElectronApplication): void {
  const diagnostics: ApplicationDiagnostics = {
    processOutput: [],
    rendererOutput: [],
    tracingActive: false
  }

  captureProcessOutput(electronApp.process(), diagnostics)
  applicationDiagnostics.set(electronApp, diagnostics)
  for (const page of electronApp.windows()) {
    captureRendererOutput(page, diagnostics)
  }
  electronApp.on('window', (page) => captureRendererOutput(page, diagnostics))
}

export function readE2eProcessOutput(electronApp: ElectronApplication): readonly string[] {
  return [...requireApplicationDiagnostics(electronApp).processOutput]
}

export async function startE2eTracing(electronApp: ElectronApplication): Promise<void> {
  const diagnostics = requireApplicationDiagnostics(electronApp)

  await electronApp.context().tracing.start({ screenshots: true, snapshots: true })
  diagnostics.tracingActive = true
}

export async function captureE2eFailureDiagnostics(input: {
  readonly electronApp: ElectronApplication
  readonly page?: Page
  readonly taskName: string
  readonly workbench: DiagnosticWorkbench
}): Promise<void> {
  await captureFailureArtifacts({
    diagnostics: requireApplicationDiagnostics(input.electronApp),
    electronApp: input.electronApp,
    page: input.page,
    taskName: input.taskName,
    workbench: input.workbench
  })
}

function captureProcessOutput(
  electronProcess: ChildProcess,
  diagnostics: ApplicationDiagnostics
): void {
  electronProcess.stdout?.on('data', (chunk) => {
    appendDiagnosticOutput(diagnostics.processOutput, `stdout: ${String(chunk)}`)
  })
  electronProcess.stderr?.on('data', (chunk) => {
    appendDiagnosticOutput(diagnostics.processOutput, `stderr: ${String(chunk)}`)
  })
}

function captureRendererOutput(page: Page, diagnostics: ApplicationDiagnostics): void {
  page.on('console', (message) => {
    appendDiagnosticOutput(
      diagnostics.rendererOutput,
      `console.${message.type()}: ${message.text()}`
    )
  })
  page.on('pageerror', (error) => {
    appendDiagnosticOutput(diagnostics.rendererOutput, `pageerror: ${error.stack ?? error.message}`)
  })
}

function appendDiagnosticOutput(output: string[], entry: string): void {
  output.push(entry)
  if (output.length > 200) {
    output.splice(0, output.length - 200)
  }
}

function requireApplicationDiagnostics(electronApp: ElectronApplication): ApplicationDiagnostics {
  const diagnostics = applicationDiagnostics.get(electronApp)

  if (!diagnostics) {
    throw new Error('E2E application diagnostics were not initialized.')
  }

  return diagnostics
}

async function captureFailureArtifacts(input: {
  readonly diagnostics: ApplicationDiagnostics
  readonly electronApp: ElectronApplication
  readonly page?: Page
  readonly taskName: string
  readonly workbench: DiagnosticWorkbench
}): Promise<void> {
  await mkdir(e2eArtifactDirectory, { recursive: true })
  const artifactStem = createArtifactStem(input.taskName)
  const screenshotPath = join(e2eArtifactDirectory, `${artifactStem}.png`)
  const tracePath = join(e2eArtifactDirectory, `${artifactStem}.zip`)
  const electronProcess = input.electronApp.process()
  const electronProcessState = {
    exitCode: electronProcess.exitCode,
    pid: electronProcess.pid,
    signalCode: electronProcess.signalCode
  }
  const rendererState = input.page
    ? await readRendererState(input.page)
    : { error: 'Renderer page was unavailable.' }
  const screenshotError = input.page
    ? await captureScreenshot(input.page, screenshotPath)
    : 'Renderer page was unavailable.'
  const traceError = await captureTrace(input.electronApp, input.diagnostics, tracePath)
  const providerLog = await readFile(
    join(input.workbench.appStateDirectory, 'terminal-runtime-provider', 'provider.log'),
    'utf8'
  ).catch(() => '')
  // Automatic recovery rotates the crashed provider's logs before teardown.
  // Keep bounded process stderr and the preceding instance's diagnostics too.
  const providerFailureLogs = Object.fromEntries(
    await Promise.all(
      ['provider.log.1', 'provider-process.log', 'provider-process.log.1'].map(async (name) => [
        name,
        await readFile(
          join(input.workbench.appStateDirectory, 'terminal-runtime-provider', name),
          'utf8'
        ).then(
          (contents) => contents.slice(-20_000),
          () => ''
        )
      ])
    )
  )

  await writeFile(
    join(e2eArtifactDirectory, `${artifactStem}.json`),
    `${JSON.stringify(
      {
        electronProcess: electronProcessState,
        processOutput: input.diagnostics.processOutput,
        providerLog: providerLog.slice(-20_000),
        providerFailureLogs,
        rendererOutput: input.diagnostics.rendererOutput,
        rendererState,
        screenshotError,
        traceError,
        workbench: input.workbench
      },
      null,
      2
    )}\n`,
    'utf8'
  )
}

async function readRendererState(page: Page): Promise<unknown> {
  try {
    return await withE2eDeadline(
      page.evaluate(() => ({
        activeElement:
          document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.className,
        agentTerminals: Array.from(
          document.querySelectorAll<HTMLElement>('.agent-terminal-viewport')
        ).map((element) => ({
          filter: getComputedStyle(element).filter,
          bufferedOutputLength: Number(element.dataset.agentTerminalOutputLength ?? 0),
          outputTail: element.querySelector('.xterm-rows')?.textContent?.slice(-4_000) ?? '',
          processId: element.dataset.agentTerminalProcessId,
          sessionId: element.dataset.agentTerminalSessionId,
          sourceTheme: element.dataset.agentTerminalSourceTheme,
          workspaceId: element.dataset.agentTerminalWorkspaceId
        })),
        terminalOutputs: Array.from(
          document.querySelectorAll<HTMLElement>('[data-terminal-session-id]')
        ).map((element) => ({
          ariaLabel: element.getAttribute('aria-label'),
          sessionId: element.dataset.terminalSessionId,
          outputTail: element.textContent?.slice(-4_000) ?? ''
        })),
        url: window.location.href
      })),
      e2eDiagnosticOperationTimeoutMs,
      'E2E renderer diagnostics'
    )
  } catch (error) {
    return { error: getErrorMessage(error) }
  }
}

async function captureScreenshot(page: Page, screenshotPath: string): Promise<string | null> {
  try {
    await withE2eDeadline(
      page.screenshot({
        fullPage: true,
        path: screenshotPath,
        timeout: e2eDiagnosticOperationTimeoutMs
      }),
      e2eDiagnosticOperationTimeoutMs,
      'E2E failure screenshot'
    )
    return null
  } catch (error) {
    return getErrorMessage(error)
  }
}

async function captureTrace(
  electronApp: ElectronApplication,
  diagnostics: ApplicationDiagnostics,
  tracePath: string
): Promise<string | null> {
  try {
    await stopTracing(electronApp, diagnostics, tracePath)
    return null
  } catch (error) {
    return getErrorMessage(error)
  }
}

async function stopTracing(
  electronApp: ElectronApplication,
  diagnostics: ApplicationDiagnostics,
  tracePath?: string
): Promise<void> {
  if (!diagnostics.tracingActive) {
    return
  }

  diagnostics.tracingActive = false
  await withE2eDeadline(
    electronApp.context().tracing.stop(tracePath ? { path: tracePath } : undefined),
    e2eDiagnosticOperationTimeoutMs,
    'E2E tracing stop'
  )
}

function createArtifactStem(taskName: string): string {
  const safeTaskName = taskName
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)

  return `${Date.now()}-${safeTaskName || 'e2e-failure'}`
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? (error.stack ?? error.message) : String(error)
}
