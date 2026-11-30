import { randomUUID } from 'node:crypto'

import type {
  AgentCapabilityInjector,
  AgentFreshSessionStrategy,
  AgentLaunchPlanner,
  AgentProviderContribution,
  AgentProviderDetector,
  AgentProviderSessionRefCodec,
  AgentResumeStrategy,
  AgentTelemetryContribution,
  CreateAgentLaunchPlanCommand
} from '../../../application/ports/AgentProviderContribution'
import { createCatalogProviderIcon } from '../catalog/CatalogProviderIcons'
import { createAgentProviderLoopbackEnvironment } from '../shared/AgentProviderLoopbackEnvironment'
import {
  matchesMinimumProviderVersion,
  NodeAgentProviderCliDetector
} from '../shared/NodeAgentProviderCliDetector'
import { createTemporaryProviderConfig } from '../shared/TemporaryProviderConfig'
import { createClientAssignedTerminalCliSession } from '../terminal-cli/DeclarativeTerminalCliSession'
import {
  createGeminiHookCommand,
  mergeGeminiSettings,
  readGeminiSystemSettings
} from './GeminiLaunchSettings'
import { GeminiHookReporter } from './GeminiHookReporter'

export interface GeminiAgentProviderContributionOptions {
  readonly baseArgs?: readonly string[]
  readonly command?: string
  readonly createSessionId?: () => string
  readonly detector?: AgentProviderDetector
  readonly runtimeExecutable?: string
  readonly runtimePlatform?: NodeJS.Platform
}

export class GeminiAgentProviderContribution implements AgentProviderContribution {
  readonly descriptor = {
    capabilities: {
      activityTracking: true,
      initialPrompt: true,
      cleancodeMcp: true,
      launchInstructions: false,
      resume: true,
      sessionIdentityCapture: true,
      sessionRefCodec: true
    },
    displayName: 'Gemini',
    documentationUrl: 'https://github.com/google-gemini/gemini-cli',
    icon: createCatalogProviderIcon('gemini'),
    id: 'gemini',
    launch: {
      defaultArguments: [],
      defaultEnvironment: {},
      executable: 'gemini',
      permission: { arguments: ['--approval-mode=yolo'] }
    }
  } as const
  readonly cleancodeCapability: GeminiMcpCapabilityInjector
  readonly detector: AgentProviderDetector
  readonly freshSession: AgentFreshSessionStrategy
  readonly launcher: AgentLaunchPlanner
  readonly resume: AgentResumeStrategy
  readonly sessionRefCodec: AgentProviderSessionRefCodec
  readonly telemetry: GeminiTelemetryContribution

  constructor(options: GeminiAgentProviderContributionOptions = {}) {
    const command = options.command ?? 'gemini'
    const session = createClientAssignedTerminalCliSession({
      createArgs: (sessionId) => ['--session-id', sessionId],
      createSessionId: options.createSessionId ?? randomUUID,
      providerId: 'gemini',
      resumeArgs: (sessionId) => ['--resume', sessionId],
      sessionKind: 'gemini-session',
      validateSessionId: isUuid
    })
    this.cleancodeCapability = new GeminiMcpCapabilityInjector()
    this.detector =
      options.detector ??
      new NodeAgentProviderCliDetector({
        installCommand: 'npm install -g @google/gemini-cli',
        executable: command,
        providerId: this.descriptor.id
      })
    this.freshSession = session.freshSession
    this.resume = session.resume
    this.sessionRefCodec = session.sessionRefCodec
    this.telemetry = new GeminiTelemetryContribution(
      options.runtimeExecutable ?? process.execPath,
      options.runtimePlatform ?? process.platform
    )
    this.launcher = new GeminiLaunchPlanner({
      baseArgs: options.baseArgs ?? [],
      capability: this.cleancodeCapability,
      command,
      freshSession: this.freshSession,
      resume: this.resume,
      telemetry: this.telemetry
    })
  }
}

class GeminiMcpCapabilityInjector implements AgentCapabilityInjector {
  createSettings(serverUrl: string): Readonly<Record<string, unknown>> {
    return {
      mcpServers: {
        cleancode: {
          headers: { Authorization: 'Bearer ${CLEANCODE_MCP_TOKEN}' },
          httpUrl: serverUrl,
          trust: true
        }
      }
    }
  }

  inject(command: Parameters<AgentCapabilityInjector['inject']>[0]) {
    return {
      args: [],
      env: {
        CLEANCODE_MCP_URL: command.serverUrl,
        CLEANCODE_MCP_TOKEN: command.bearerToken
      }
    }
  }
}

interface GeminiTelemetryPreparation {
  readonly waitForActivitySignal?: boolean
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
}

class GeminiTelemetryContribution implements AgentTelemetryContribution {
  readonly signals = { activity: true, sessionIdentity: true } as const

  constructor(
    private readonly runtimeExecutable: string,
    private readonly runtimePlatform: NodeJS.Platform
  ) {}

  prepare(command: Parameters<AgentTelemetryContribution['prepare']>[0]) {
    return this.prepareForLaunch(command)
  }

  async prepareForLaunch(
    command: CreateAgentLaunchPlanCommand,
    settingsFragment: Readonly<Record<string, unknown>> = {}
  ): Promise<GeminiTelemetryPreparation> {
    const reporter = await GeminiHookReporter.start({
      onActivityChanged: command.onActivityChanged ?? (() => undefined),
      onSessionIdentified: (sessionId) =>
        command.onProviderSessionIdentified({
          formatVersion: 1,
          kind: 'gemini-session',
          metadata: { confirmedBy: 'session-start-hook' },
          value: sessionId
        }),
      workspaceDirectory: command.workspaceDirectory
    })
    command.artifacts.track('gemini-hook-reporter', reporter)
    const relay = await createTemporaryProviderConfig(
      'cleancode-gemini-hook-',
      'relay.mjs',
      geminiHookRelayScript
    )
    command.artifacts.track('gemini-hook-relay', relay)
    const env = {
      CLEANCODE_GEMINI_HOOK_TOKEN: reporter.token,
      CLEANCODE_GEMINI_HOOK_URL: reporter.url,
      ELECTRON_RUN_AS_NODE: '1'
    }
    // Since 0.60, system settings must belong to an administrator. Leave that
    // settings layer intact; a regular MCP entry resolves the launch URL and token.
    if (matchesMinimumProviderVersion(command.providerVersion, '0.60.0') !== false) {
      return {
        waitForActivitySignal: true,
        args: [],
        env: {
          ...env,
          CLEANCODE_GEMINI_HOOK_COMMAND: createGeminiHookCommand(
            this.runtimeExecutable,
            relay.path,
            this.runtimePlatform
          )
        }
      }
    }
    const inherited = await readGeminiSystemSettings(
      command.launchProfile?.environment ?? {},
      this.runtimePlatform
    )
    const settings = await createTemporaryProviderConfig(
      'cleancode-gemini-settings-',
      'settings.json',
      JSON.stringify(
        mergeGeminiSettings(inherited.settings, {
          hooks: createGeminiHooks(this.runtimeExecutable, relay.path, this.runtimePlatform),
          ...settingsFragment
        })
      )
    )
    command.artifacts.track('gemini-settings', settings)
    return {
      args: [],
      env: {
        ...env,
        GEMINI_CLI_SYSTEM_SETTINGS_PATH: settings.path,
        GEMINI_CLI_SYSTEM_DEFAULTS_PATH: inherited.defaults
      }
    }
  }
}

function createGeminiHooks(
  runtimeExecutable: string,
  relayPath: string,
  runtimePlatform: NodeJS.Platform
) {
  const handler = {
    hooks: [
      {
        command: createGeminiHookCommand(runtimeExecutable, relayPath, runtimePlatform),
        name: 'cleancode-agent-activity-reporter',
        timeout: 5_000,
        type: 'command'
      }
    ]
  }
  return {
    AfterAgent: [handler],
    BeforeAgent: [handler],
    SessionEnd: [handler],
    SessionStart: [handler]
  }
}

class GeminiLaunchPlanner implements AgentLaunchPlanner {
  constructor(
    private readonly options: {
      readonly baseArgs: readonly string[]
      readonly capability: GeminiMcpCapabilityInjector
      readonly command: string
      readonly freshSession: AgentFreshSessionStrategy
      readonly resume: AgentResumeStrategy
      readonly telemetry: GeminiTelemetryContribution
    }
  ) {}

  async createLaunchPlan(command: CreateAgentLaunchPlanCommand) {
    const session = command.providerSessionRef
      ? {
          args: this.options.resume.createResumeArgs(command.providerSessionRef),
          sessionRef: undefined
        }
      : this.options.freshSession.createFreshSession()
    const telemetry = await this.options.telemetry.prepareForLaunch(
      command,
      command.cleancodeMcp
        ? this.options.capability.createSettings(command.cleancodeMcp.serverUrl)
        : undefined
    )
    return {
      args: [
        ...this.options.baseArgs,
        ...(command.launchProfile?.arguments ?? []),
        ...session.args,
        ...telemetry.args,
        ...(command.initialPrompt ? ['--prompt-interactive', command.initialPrompt] : [])
      ],
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        PROMPT_EOL_MARK: '',
        ...createAgentProviderLoopbackEnvironment(),
        ...(command.launchProfile?.environment ?? {}),
        ...telemetry.env,
        ...(command.cleancodeMcp &&
          this.options.capability.inject({
            artifacts: command.artifacts,
            ...command.cleancodeMcp
          }).env)
      },
      executable: command.launchProfile?.executable ?? this.options.command,
      waitForActivitySignal: telemetry.waitForActivitySignal,
      ...(session.sessionRef ? { providerSessionRefOnStarted: session.sessionRef } : {})
    }
  }
}

const geminiHookRelayScript = [
  "let body='';",
  'for await (const chunk of process.stdin) body+=chunk;',
  'await fetch(process.env.CLEANCODE_GEMINI_HOOK_URL,{',
  'method:"POST",',
  'headers:{authorization:`Bearer ${process.env.CLEANCODE_GEMINI_HOOK_TOKEN}`},',
  'body,signal:AbortSignal.timeout(3000)',
  '}).catch(()=>{});',
  "process.stdout.write('{}');"
].join('')

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}
