import { createAgentError } from '../../../application/errors/AgentErrors'

import type {
  AgentCapabilityInjector,
  AgentLaunchPlanner,
  AgentProviderContribution,
  AgentProviderDetector,
  AgentProviderSessionRefCodec,
  AgentResumeStrategy,
  AgentRuntimeArtifact,
  AgentTelemetryContribution,
  CreateAgentLaunchPlanCommand
} from '../../../application/ports/AgentProviderContribution'
import { agentMcpLaunchInstructions } from '../../../application/dto/AgentMcpInstructions'
import {
  ProviderSessionRef,
  type ProviderSessionRefSnapshot
} from '../../../domain/value-objects/ProviderSessionRef'
import { CodexThreadIdentityReporter } from '../../pty/CodexThreadIdentityReporter'
import { resolveAgentProviderInstallCommand } from '../shared/AgentProviderInstallation'
import { createAgentProviderLoopbackEnvironment } from '../shared/AgentProviderLoopbackEnvironment'
import { codexProviderIcon } from '../shared/AgentProviderBrandIcons'
import { NodeAgentProviderCliDetector } from '../shared/NodeAgentProviderCliDetector'
import { createTemporaryProviderConfig } from '../shared/TemporaryProviderConfig'
import {
  prepareCodexNativeMessageLaunch,
  projectCodexServerArguments
} from './CodexNativeMessageLaunch'
import {
  resolveCodexSessionEndHookTrust,
  type CodexSessionEndHookTrustResolver
} from './CodexSessionEndHookTrustResolver'
import {
  resolveCodexThreadIdPrefix,
  type CodexThreadPrefixResolver
} from './CodexThreadPrefixResolver'
import { serializeCodexTomlString, serializeCodexTomlStringArray } from './CodexTomlConfiguration'
import {
  inspectCodexThreadResumability,
  type CodexThreadResumabilityInspector
} from './CodexThreadResumabilityInspector'

export const codexInstallCommands = {
  linux: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh',
  macos: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh',
  windows:
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://chatgpt.com/codex/install.ps1 | iex"'
} as const
interface CodexTelemetryRuntime extends AgentRuntimeArtifact {
  readonly env: Readonly<Record<string, string>>
  readonly notifyCommand: readonly string[]
  readonly onTerminalTitleChanged?: (title: string) => void
  readonly sessionEndHook?: {
    readonly command: string
    readonly configuration: string
  }
}

type CodexTelemetryFactory = (command: {
  readonly appServerArgs: readonly string[]
  readonly environment: Readonly<Record<string, string>>
  readonly executable: string
  readonly onExecutionDirectoryChanged?: CreateAgentLaunchPlanCommand['onExecutionDirectoryChanged']
  readonly onProviderSessionIdentified: (sessionRef: ProviderSessionRefSnapshot) => void
  readonly onConversationTitle?: CreateAgentLaunchPlanCommand['onConversationTitle']
  readonly onTurnCompleted?: () => void
  readonly workspaceDirectory: string
}) => Promise<CodexTelemetryRuntime>

export interface CodexAgentProviderContributionOptions {
  readonly baseArgs?: readonly string[]
  readonly command?: string
  readonly detector?: AgentProviderDetector
  readonly hookTrustResolver?: CodexSessionEndHookTrustResolver
  readonly runtimeExecutable?: string
  readonly runtimePlatform?: NodeJS.Platform
  readonly telemetryFactory?: CodexTelemetryFactory
  readonly threadPrefixResolver?: CodexThreadPrefixResolver
  readonly threadResumabilityInspector?: CodexThreadResumabilityInspector
}

function codexTerminalColorPairs(runtimePlatform: NodeJS.Platform) {
  // Native Codex 0.172.0 uses different light status foregrounds on Windows.
  const lightStatus =
    runtimePlatform === 'win32'
      ? { model: 0x786e59, directory: 0x5b7759 }
      : { model: 0x966521, directory: 0x3b7e2c }
  return [
    { role: 'background', dark: 0x3a3d40, light: 0xe8eaeb }, // composer
    { role: 'background', dark: 0x434648, light: 0xedeff0 }, // submitted prompt
    { role: 'foreground', dark: 0xf6e2b7, light: lightStatus.model },
    { role: 'foreground', dark: 0xabdfa7, light: lightStatus.directory },
    { role: 'foreground', dark: 0x8d939a, light: 0x6a707c }, // secondary status text
    { role: 'foreground', dark: 0xd6dee8, light: 0x373f50 }, // key hint
    { role: 'foreground', dark: 0xc4a767, light: 0x8b6214 }, // warning
    { role: 'foreground', dark: 0x63a8f8, light: 0x1c64c8 }, // accent
    { role: 'foreground', dark: 0xf38ba8, light: 0xd20f39 } // tip
  ] as const
}

export class CodexAgentProviderContribution implements AgentProviderContribution {
  private static readonly descriptor = {
    capabilities: {
      imagePasteLabel: '[Image #n]',
      activityTracking: false,
      nativeMessages: true,
      initialPrompt: true,
      cleancodeMcp: true,
      launchInstructions: true,
      resume: true,
      sessionIdentityCapture: true,
      sessionRefCodec: true
    },
    displayName: 'Codex',
    documentationUrl: 'https://developers.openai.com/codex/cli/',
    icon: codexProviderIcon,
    id: 'codex',
    launch: {
      defaultArguments: [],
      defaultEnvironment: {},
      executable: 'codex',
      permission: { arguments: ['--dangerously-bypass-approvals-and-sandbox'] }
    }
  } as const
  readonly descriptor
  readonly detector: AgentProviderDetector
  readonly sessionRefCodec: AgentProviderSessionRefCodec = new CodexSessionRefCodec()
  readonly resume: AgentResumeStrategy = new CodexResumeStrategy(this.sessionRefCodec)
  readonly telemetry: CodexTelemetryContribution
  readonly cleancodeCapability: AgentCapabilityInjector
  readonly launcher: AgentLaunchPlanner

  constructor(options: CodexAgentProviderContributionOptions = {}) {
    const command = options.command ?? 'codex'
    const baseArgs = options.baseArgs ?? []
    const runtimeExecutable = options.runtimeExecutable ?? process.execPath
    const runtimePlatform = options.runtimePlatform ?? process.platform
    this.descriptor = {
      ...CodexAgentProviderContribution.descriptor,
      terminalColorPairs: codexTerminalColorPairs(runtimePlatform)
    }
    const inspectThread = options.threadResumabilityInspector ?? inspectCodexThreadResumability
    this.detector =
      options.detector ??
      new NodeAgentProviderCliDetector({
        executable: command,
        installCommand: resolveAgentProviderInstallCommand(codexInstallCommands),
        providerId: this.descriptor.id
      })
    this.telemetry = new CodexTelemetryContribution(
      options.telemetryFactory ??
        ((telemetryCommand) =>
          createCodexTelemetryRuntime(
            telemetryCommand,
            runtimeExecutable,
            options.threadPrefixResolver ?? resolveCodexThreadIdPrefix,
            runtimePlatform
          )),
      command,
      options.hookTrustResolver ?? resolveCodexSessionEndHookTrust,
      baseArgs,
      runtimePlatform
    )
    this.cleancodeCapability = new CodexCleancodeCapabilityInjector(runtimePlatform)
    this.launcher = new CodexLaunchPlanner({
      baseArgs,
      cleancodeCapability: this.cleancodeCapability,
      command,
      inspectThread,
      runtimeExecutable,
      runtimePlatform,
      resume: this.resume,
      telemetry: this.telemetry
    })
  }
}

class CodexResumeStrategy implements AgentResumeStrategy {
  constructor(private readonly sessionRefCodec: AgentProviderSessionRefCodec) {}

  createResumeArgs(sessionRef: ProviderSessionRefSnapshot): readonly string[] {
    const parsed = this.sessionRefCodec.parse(sessionRef)
    return ['resume', parsed.value]
  }
}

class CodexSessionRefCodec implements AgentProviderSessionRefCodec {
  parse(sessionRef: ProviderSessionRefSnapshot): ProviderSessionRefSnapshot {
    const parsed = ProviderSessionRef.create(sessionRef).toSnapshot()
    if (
      parsed.formatVersion !== 1 ||
      parsed.kind !== 'codex-thread' ||
      !isCodexThreadUuid(parsed.value)
    ) {
      throw createAgentError(
        'AGENT_SESSION_INVALID',
        'Unsupported Codex Provider session reference.',
        { providerId: 'codex' }
      )
    }
    return parsed
  }
}

function isCodexThreadUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

class CodexTelemetryContribution implements AgentTelemetryContribution {
  readonly signals = { activity: false, sessionIdentity: true } as const

  constructor(
    private readonly factory: CodexTelemetryFactory,
    private readonly defaultExecutable: string,
    private readonly resolveHookTrust: CodexSessionEndHookTrustResolver,
    private readonly baseArgs: readonly string[],
    private readonly runtimePlatform: NodeJS.Platform
  ) {}

  async prepare(command: Parameters<AgentTelemetryContribution['prepare']>[0]) {
    return this.prepareForExecutable(command, this.defaultExecutable)
  }

  async prepareForExecutable(command: CreateAgentLaunchPlanCommand, executable: string) {
    const runtime = await this.factory({
      appServerArgs: [...this.baseArgs, ...(command.launchProfile?.arguments ?? [])],
      environment: command.launchProfile?.environment ?? {},
      executable,
      onExecutionDirectoryChanged: command.onExecutionDirectoryChanged,
      onProviderSessionIdentified: command.onProviderSessionIdentified,
      onConversationTitle: command.onConversationTitle,
      onTurnCompleted: command.onTurnCompleted,
      workspaceDirectory: command.workspaceDirectory
    })
    command.artifacts.track('codex-notify-reporter', runtime)
    const telemetryArgs = [
      '--config',
      `tui.terminal_title=${serializeCodexTomlStringArray(
        ['thread-title', 'thread-id'],
        this.runtimePlatform
      )}`,
      '--config',
      `notify=${serializeCodexTomlStringArray(runtime.notifyCommand, this.runtimePlatform)}`
    ]
    if (!runtime.sessionEndHook) {
      return {
        args: telemetryArgs,
        env: runtime.env,
        onTerminalTitleChanged: runtime.onTerminalTitleChanged
      }
    }
    let hookTrustConfiguration: string | null = null
    try {
      hookTrustConfiguration = await this.resolveHookTrust({
        executable,
        hookCommand: runtime.sessionEndHook.command,
        hookConfiguration: runtime.sessionEndHook.configuration,
        workspaceDirectory: command.workspaceDirectory
      })
    } catch {
      // Older Codex versions still retain their legacy notify integration.
    }
    if (!hookTrustConfiguration) {
      return {
        args: telemetryArgs,
        env: runtime.env,
        onTerminalTitleChanged: runtime.onTerminalTitleChanged
      }
    }
    return {
      args: [
        '--config',
        runtime.sessionEndHook.configuration,
        '--config',
        hookTrustConfiguration,
        ...telemetryArgs
      ],
      env: runtime.env,
      onTerminalTitleChanged: runtime.onTerminalTitleChanged
    }
  }
}

class CodexCleancodeCapabilityInjector implements AgentCapabilityInjector {
  constructor(private readonly runtimePlatform: NodeJS.Platform) {}

  inject(command: Parameters<AgentCapabilityInjector['inject']>[0]) {
    const serialize = (value: string) => serializeCodexTomlString(value, this.runtimePlatform)
    return {
      args: [
        '--config',
        'features.mcp_tool_list_changed=true',
        '--config',
        `mcp_servers.cleancode={url=${serialize(command.serverUrl)},bearer_token_env_var=${serialize('CLEANCODE_MCP_TOKEN')},enabled=true,default_tools_approval_mode=${serialize('approve')}}`,
        '--config',
        `developer_instructions=${serialize(agentMcpLaunchInstructions)}`
      ],
      env: createMcpEnvironment(command.bearerToken)
    }
  }
}

class CodexLaunchPlanner implements AgentLaunchPlanner {
  constructor(
    private readonly options: {
      readonly baseArgs: readonly string[]
      readonly cleancodeCapability: AgentCapabilityInjector
      readonly command: string
      readonly inspectThread: CodexThreadResumabilityInspector
      readonly runtimeExecutable: string
      readonly runtimePlatform: NodeJS.Platform
      readonly resume: AgentResumeStrategy
      readonly telemetry: CodexTelemetryContribution
    }
  ) {}

  async createLaunchPlan(command: CreateAgentLaunchPlanCommand) {
    const executable = command.launchProfile?.executable ?? this.options.command
    const resumeArgs = command.providerSessionRef
      ? this.options.resume.createResumeArgs(command.providerSessionRef)
      : []
    const ref = command.providerSessionRef
    let identify: ((threadId: string) => void) | undefined
    // Both probes are launch-local. Let both settle before returning or disposing
    // the reporter, even if the other probe fails during preparation.
    const [inspection, preparation] = await Promise.allSettled([
      ref &&
        this.options.inspectThread({
          appServerArgs: [...this.options.baseArgs, ...(command.launchProfile?.arguments ?? [])],
          environment: command.launchProfile?.environment ?? {},
          executable,
          threadId: resumeArgs[1]!,
          ...(command.onConversationTitle && {
            onTitle: (title) => command.onConversationTitle?.(ref, title)
          }),
          workspaceDirectory: command.workspaceDirectory
        }),
      this.options.telemetry.prepareForExecutable(
        {
          ...command,
          onProviderSessionIdentified: (ref) => {
            command.onProviderSessionIdentified(ref)
            identify?.(ref.value)
          }
        },
        executable
      )
    ])
    if (inspection.status === 'rejected') throw inspection.reason
    if (preparation.status === 'rejected') throw preparation.reason
    const discardProviderSessionRef = inspection.value === 'missing'
    const telemetry = preparation.value
    const capability = command.cleancodeMcp
      ? await this.options.cleancodeCapability.inject({
          ...command.cleancodeMcp,
          artifacts: command.artifacts
        })
      : { args: [], env: {} }
    const nativePlan = {
      args: [
        ...this.options.baseArgs,
        ...(command.launchProfile?.arguments ?? []),
        ...(discardProviderSessionRef ? [] : resumeArgs),
        '--no-alt-screen',
        '-C',
        command.workspaceDirectory,
        ...capability.args,
        ...telemetry.args,
        ...(command.initialPrompt ? ['--', command.initialPrompt] : [])
      ],
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        PROMPT_EOL_MARK: '',
        ...(command.launchProfile?.environment ?? {}),
        ...capability.env,
        ...telemetry.env,
        ...createAgentProviderLoopbackEnvironment()
      },
      discardProviderSessionRef,
      executable,
      gracefulShutdown: {
        inputIntervalMs: 100,
        inputs: ['\x1b[27;1u', '\x15/quit', '\r', '\r'],
        timeoutMs: 1_800
      },
      onTerminalTitleChanged: telemetry.onTerminalTitleChanged
    }
    const serverArgs = projectCodexServerArguments(
      [...this.options.baseArgs, ...(command.launchProfile?.arguments ?? [])],
      resumeArgs.length > 0 && !discardProviderSessionRef
    )
    return prepareCodexNativeMessageLaunch({
      command,
      nativePlan,
      serverArgs: serverArgs ? [...serverArgs, ...capability.args, ...telemetry.args] : null,
      runtimeExecutable: this.options.runtimeExecutable,
      runtimePlatform: this.options.runtimePlatform,
      bindIdentity: (listener) => {
        identify = listener
      }
    })
  }
}

async function createCodexTelemetryRuntime(
  command: {
    readonly appServerArgs: readonly string[]
    readonly environment: Readonly<Record<string, string>>
    readonly executable: string
    readonly onExecutionDirectoryChanged?: CreateAgentLaunchPlanCommand['onExecutionDirectoryChanged']
    readonly onProviderSessionIdentified: (sessionRef: ProviderSessionRefSnapshot) => void
    readonly onConversationTitle?: CreateAgentLaunchPlanCommand['onConversationTitle']
    readonly onTurnCompleted?: () => void
    readonly workspaceDirectory: string
  },
  runtimeExecutable: string,
  resolveThreadPrefix: CodexThreadPrefixResolver,
  runtimePlatform: NodeJS.Platform
): Promise<CodexTelemetryRuntime> {
  const reporter = await CodexThreadIdentityReporter.start({
    onExecutionDirectoryChanged: command.onExecutionDirectoryChanged,
    onThreadTitle: (threadId, title) =>
      command.onConversationTitle?.(
        { formatVersion: 1, kind: 'codex-thread', value: threadId },
        title
      ),
    onThreadIdentified: (threadId) =>
      command.onProviderSessionIdentified({
        formatVersion: 1,
        kind: 'codex-thread',
        value: threadId
      }),
    onTurnCompleted: command.onTurnCompleted,
    resolveThreadIdPrefix: (prefix) =>
      resolveThreadPrefix({
        appServerArgs: command.appServerArgs,
        environment: command.environment,
        executable: command.executable,
        prefix,
        workspaceDirectory: command.workspaceDirectory
      })
  })
  let relay: AgentRuntimeArtifact & { readonly path: string }
  try {
    relay = await createTemporaryProviderConfig(
      'cleancode-codex-hook-',
      'relay.mjs',
      codexHookRelayScript
    )
  } catch (error) {
    await reporter.close()
    throw error
  }
  const sessionEndHook = createCodexSessionEndHook(runtimeExecutable, relay.path, runtimePlatform)
  return {
    dispose: async () => {
      try {
        await reporter.close()
      } finally {
        await relay.dispose()
      }
    },
    env: {
      CLEANCODE_CODEX_NOTIFY_TOKEN: reporter.token,
      CLEANCODE_CODEX_NOTIFY_URL: reporter.url,
      ELECTRON_RUN_AS_NODE: '1'
    },
    notifyCommand: [runtimeExecutable, relay.path],
    onTerminalTitleChanged: (title) => reporter.acceptTerminalTitle(title),
    sessionEndHook
  }
}

function createMcpEnvironment(bearerToken: string): Record<string, string> {
  return { CLEANCODE_MCP_TOKEN: bearerToken }
}

const codexHookRelayScript = [
  "let body=process.argv.length>2?process.argv.at(-1):'';",
  'if(!body) for await (const chunk of process.stdin) body+=chunk;',
  'await fetch(process.env.CLEANCODE_CODEX_NOTIFY_URL,{',
  'method:"POST",',
  'headers:{authorization:`Bearer ${process.env.CLEANCODE_CODEX_NOTIFY_TOKEN}`},',
  'body',
  '}).catch(()=>{});'
].join('')

function createCodexSessionEndHook(
  runtimeExecutable: string,
  relayPath: string,
  runtimePlatform: NodeJS.Platform
) {
  const command =
    runtimePlatform === 'win32'
      ? createWindowsRelayInvocation(runtimeExecutable, relayPath).join(' ')
      : [runtimeExecutable, relayPath].map(quotePosixShellArgument).join(' ')
  const commandWindows =
    runtimePlatform === 'win32'
      ? command
      : createWindowsRelayInvocation(runtimeExecutable, relayPath).join(' ')
  const serialize = (value: string) => serializeCodexTomlString(value, runtimePlatform)
  return {
    command: runtimePlatform === 'win32' ? commandWindows : command,
    configuration: [
      `hooks.SessionEnd=[{hooks=[{type=${serialize('command')},command=`,
      serialize(command),
      ',commandWindows=',
      serialize(commandWindows),
      ',timeout=3}]}]'
    ].join('')
  }
}

function quotePosixShellArgument(value: string): string {
  return `'${value.replaceAll("'", "'\"'\"'")}'`
}

function createWindowsRelayInvocation(
  runtimeExecutable: string,
  relayPath: string
): readonly string[] {
  const encodedScript = Buffer.from(
    [
      '$encoding = [System.Text.Encoding]::UTF8',
      `$runtime = $encoding.GetString([System.Convert]::FromBase64String('${encodeUtf8(runtimeExecutable)}'))`,
      `$relay = $encoding.GetString([System.Convert]::FromBase64String('${encodeUtf8(relayPath)}'))`,
      '& $runtime $relay',
      'exit $LASTEXITCODE'
    ].join('\n'),
    'utf16le'
  ).toString('base64')
  return [
    'powershell.exe',
    '-NoLogo',
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    encodedScript
  ]
}

function encodeUtf8(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64')
}
