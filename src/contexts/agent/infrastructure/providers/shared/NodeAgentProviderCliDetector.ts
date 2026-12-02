import { execFile, type ChildProcess } from 'node:child_process'

import type {
  AgentProviderAvailability,
  AgentProviderDetector,
  AgentProviderLaunchProfile
} from '../../../application/ports/AgentProviderContribution'

export type AgentProviderCliCommandRunner = (
  executable: string,
  args: readonly string[],
  options: {
    readonly timeoutMs: number
    readonly environment?: Readonly<Record<string, string>>
    readonly cwd?: string
  }
) => Promise<{ readonly stderr: string; readonly stdout: string }>

export interface AgentProviderCliProcessInvocation {
  readonly args: readonly string[]
  readonly executable: string
  readonly missingCommandMarker?: string
}

interface NodeAgentProviderCliDetectorOptions {
  readonly executable: string
  readonly installCommand: string
  readonly minimumVersion?: string
  readonly providerId: string
  readonly runCommand?: AgentProviderCliCommandRunner
  readonly versionArgs?: readonly string[]
}

const standardInspectionTimeoutMs = 2_000
const windowsInspectionTimeoutMs = 10_000

export class NodeAgentProviderCliDetector implements AgentProviderDetector {
  private readonly runCommand: AgentProviderCliCommandRunner
  private readonly activeCommands = new Set<() => Promise<void>>()
  private disposed = false

  constructor(private readonly options: NodeAgentProviderCliDetectorOptions) {
    this.runCommand =
      options.runCommand ??
      ((executable, args, options) =>
        runAgentProviderCliCommand(executable, args, options, this.activeCommands))
  }

  async dispose(): Promise<void> {
    this.disposed = true
    await Promise.all(Array.from(this.activeCommands, (stop) => stop()))
  }

  inspect(): Promise<AgentProviderAvailability> {
    return this.inspectLaunch({ executable: this.options.executable, environment: {} })
  }

  async inspectLaunch(
    profile: Pick<AgentProviderLaunchProfile, 'executable' | 'environment'>,
    workingDirectory?: string
  ): Promise<AgentProviderAvailability> {
    if (this.disposed) return this.unavailable('command_failed')
    try {
      const result = await this.runCommand(
        profile.executable,
        this.options.versionArgs ?? ['--version'],
        {
          timeoutMs: resolveAgentProviderInspectionTimeout(),
          ...(Object.keys(profile.environment).length ? { environment: profile.environment } : {}),
          ...(workingDirectory ? { cwd: workingDirectory } : {})
        }
      )
      const version = `${result.stdout}\n${result.stderr}`.trim()
      if (!version) return this.unavailable('invalid_output')
      if (
        this.options.minimumVersion &&
        matchesMinimumProviderVersion(version, this.options.minimumVersion) === false
      ) {
        return {
          installCommand: this.options.installCommand,
          minimumVersion: this.options.minimumVersion,
          providerId: this.options.providerId,
          status: 'upgrade_required',
          version
        }
      }
      return {
        providerId: this.options.providerId,
        status: 'installed',
        version
      }
    } catch (error) {
      const commandError = readCommandError(error)
      if (commandError?.code === 'ENOENT') {
        return {
          installCommand: this.options.installCommand,
          providerId: this.options.providerId,
          reason: 'not_found',
          status: 'missing',
          version: null
        }
      }
      if (commandError?.killed === true || commandError?.code === 'ETIMEDOUT') {
        return this.unavailable('timed_out')
      }
      if (commandError?.code === 'EACCES' || commandError?.code === 'EPERM') {
        return this.unavailable('permission_denied')
      }
      return this.unavailable('command_failed')
    }
  }

  private unavailable(
    reason: Extract<
      AgentProviderAvailability,
      { readonly status: 'temporarily_unavailable' }
    >['reason']
  ): AgentProviderAvailability {
    return {
      providerId: this.options.providerId,
      reason,
      status: 'temporarily_unavailable',
      version: null
    }
  }
}

export function resolveAgentProviderInspectionTimeout(
  runtimePlatform: NodeJS.Platform = process.platform
): number {
  return runtimePlatform === 'win32' ? windowsInspectionTimeoutMs : standardInspectionTimeoutMs
}

type SemanticVersion = readonly [major: number, minor: number, patch: number]

export function matchesMinimumProviderVersion(
  version: string | undefined,
  minimum: string
): boolean | undefined {
  const current = version && readSemanticVersion(version)
  const threshold = readSemanticVersion(minimum)
  if (!current || !threshold) return undefined
  return compareSemanticVersions(current, threshold) >= 0
}

function readSemanticVersion(value: string): SemanticVersion | null {
  const match = /(?:^|\D)(\d+)\.(\d+)\.(\d+)(?:\D|$)/.exec(value)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function compareSemanticVersions(first: SemanticVersion, second: SemanticVersion): number {
  for (let index = 0; index < first.length; index += 1) {
    const difference = first[index]! - second[index]!
    if (difference !== 0) return difference
  }
  return 0
}

function readCommandError(error: unknown): {
  readonly code?: string | number | null
  readonly killed?: boolean
} | null {
  return typeof error === 'object' && error !== null ? error : null
}

function runAgentProviderCliCommand(
  executable: string,
  args: readonly string[],
  options: Parameters<AgentProviderCliCommandRunner>[2],
  activeCommands: Set<() => Promise<void>>
): Promise<{ readonly stderr: string; readonly stdout: string }> {
  const invocation = createAgentProviderCliProcessInvocation(executable, args)
  return new Promise((resolve, reject) => {
    let timedOut = false
    const child = execFile(
      invocation.executable,
      [...invocation.args],
      {
        cwd: options.cwd,
        env: providerInspectionEnvironment(options.environment),
        windowsHide: true
      },
      (error, stdout, stderr) => {
        if (timedOut) {
          reject(
            Object.assign(new Error('Provider version probe timed out.'), { code: 'ETIMEDOUT' })
          )
          return
        }
        if (error) {
          if (invocation.missingCommandMarker && stderr.includes(invocation.missingCommandMarker)) {
            reject(Object.assign(error, { code: 'ENOENT' }))
            return
          }
          reject(error)
          return
        }
        resolve({ stderr, stdout })
      }
    )
    // --version never consumes input. In particular, the Windows shim must see EOF.
    child.stdin?.end()
    let stopping = false
    const closed = new Promise<void>((resolveClose) =>
      child.once('close', () => {
        clearTimeout(deadline)
        activeCommands.delete(stop)
        resolveClose()
      })
    )
    const stop = () => {
      if (stopping) return closed
      stopping = true
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        terminateVersionProbe(child, child.pid)
      }
      child.stdout?.destroy()
      child.stderr?.destroy()
      return closed
    }
    const deadline = setTimeout(() => {
      timedOut = true
      void stop()
    }, options.timeoutMs)
    activeCommands.add(stop)
  })
}

function terminateVersionProbe(child: ChildProcess, pid: number): void {
  if (process.platform !== 'win32') {
    child.kill('SIGKILL')
    return
  }
  // The npm shim or native CLI can inherit the PowerShell process's output handles.
  execFile(
    'taskkill.exe',
    ['/PID', String(pid), '/T', '/F'],
    { windowsHide: true, timeout: 1_500 },
    (error) => {
      if (error && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    }
  )
}

function providerInspectionEnvironment(
  overrides?: Readonly<Record<string, string>>
): NodeJS.ProcessEnv {
  if (!overrides) return process.env
  const environment = { ...process.env }
  if (process.platform === 'win32') {
    // Node forwards only one spelling of each variable to a Windows child.
    const replaced = new Set(Object.keys(overrides).map((key) => key.toUpperCase()))
    for (const key of Object.keys(environment)) {
      if (replaced.has(key.toUpperCase())) delete environment[key]
    }
  }
  return Object.assign(environment, overrides)
}

export function createAgentProviderCliProcessInvocation(
  executable: string,
  args: readonly string[],
  runtimePlatform: NodeJS.Platform = process.platform
): AgentProviderCliProcessInvocation {
  if (runtimePlatform !== 'win32') return { args, executable }

  const missingCommandMarker = 'CLEANCODE_PROVIDER_CLI_NOT_FOUND'
  const encodedScript = Buffer.from(
    createWindowsProviderInspectionScript(executable, args, missingCommandMarker),
    'utf16le'
  ).toString('base64')
  return {
    args: [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-EncodedCommand',
      encodedScript
    ],
    executable: 'powershell.exe',
    missingCommandMarker
  }
}

function createWindowsProviderInspectionScript(
  executable: string,
  args: readonly string[],
  missingCommandMarker: string
): string {
  const arguments_ = args.map(
    (argument) => `  (Decode-CleancodeProviderValue '${encodeUtf8(argument)}')`
  )
  return [
    '$cleancodeProviderEncoding = [System.Text.Encoding]::UTF8',
    'function Decode-CleancodeProviderValue([string] $value) {',
    '  return $cleancodeProviderEncoding.GetString([System.Convert]::FromBase64String($value))',
    '}',
    `$cleancodeProviderExecutable = Decode-CleancodeProviderValue '${encodeUtf8(executable)}'`,
    '$cleancodeProviderArguments = @(',
    arguments_.join('\n'),
    ')',
    'try {',
    '  & $cleancodeProviderExecutable @cleancodeProviderArguments',
    '  $cleancodeProviderSucceeded = $?',
    '  $cleancodeProviderNativeExitCode = $LASTEXITCODE',
    '  if ($null -ne $cleancodeProviderNativeExitCode) {',
    '    exit [int]$cleancodeProviderNativeExitCode',
    '  }',
    '  if ($cleancodeProviderSucceeded) { exit 0 }',
    '  exit 1',
    '} catch [System.Management.Automation.CommandNotFoundException] {',
    `  [Console]::Error.Write('${missingCommandMarker}')`,
    '  exit 127',
    '} catch {',
    '  [Console]::Error.WriteLine($_.Exception.Message)',
    '  exit 1',
    '}'
  ].join('\n')
}

function encodeUtf8(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64')
}
