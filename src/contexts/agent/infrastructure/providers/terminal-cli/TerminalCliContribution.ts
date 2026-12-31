import { createAgentError } from '../../../application/errors/AgentErrors'
import type {
  AgentCapabilityInjector,
  AgentFreshSessionStrategy,
  AgentLaunchPlanner,
  AgentProviderContribution,
  AgentProviderDescriptor,
  AgentProviderDetector,
  AgentProviderLaunchConfiguration,
  AgentProviderSessionRefCodec,
  AgentResumeStrategy,
  AgentTelemetryContribution
} from '../../../application/ports/AgentProviderContribution'
import { NodeAgentProviderCommandDetector } from '../shared/NodeAgentProviderCommandDetector'
import { createAgentProviderLoopbackEnvironment } from '../shared/AgentProviderLoopbackEnvironment'
import type { DeclarativeTerminalCliSession } from './DeclarativeTerminalCliSession'

export interface TerminalCliAgentProviderOptions {
  readonly command?: string
  readonly detector?: AgentProviderDetector
}

interface TerminalCliAgentProviderConfig {
  readonly cleancodeCapability?: AgentCapabilityInjector
  readonly detectionExecutable?: string
  readonly executableAliases?: readonly string[]
  readonly launch: AgentProviderLaunchConfiguration
  readonly providerId: string
  readonly requiredExecutables?: readonly string[]
  readonly session?: DeclarativeTerminalCliSession
  readonly telemetry?: AgentTelemetryContribution
}

export const baselineTerminalCliCapabilities = {
  activityTracking: false,
  cleancodeMcp: false,
  launchInstructions: false,
  resume: false,
  sessionIdentityCapture: false,
  sessionRefCodec: false
} as const

export const resumableTerminalCliCapabilities = {
  ...baselineTerminalCliCapabilities,
  resume: true,
  sessionIdentityCapture: true,
  sessionRefCodec: true
} as const

export abstract class TerminalCliAgentProviderContribution implements AgentProviderContribution {
  abstract readonly descriptor: AgentProviderDescriptor
  readonly cleancodeCapability?: AgentCapabilityInjector
  readonly detector: AgentProviderDetector
  readonly freshSession?: AgentFreshSessionStrategy
  readonly launcher: AgentLaunchPlanner
  readonly resume?: AgentResumeStrategy
  readonly sessionRefCodec?: AgentProviderSessionRefCodec
  readonly telemetry?: AgentTelemetryContribution

  protected constructor(
    config: TerminalCliAgentProviderConfig,
    options: TerminalCliAgentProviderOptions
  ) {
    const command = options.command ?? config.launch.executable
    this.cleancodeCapability = config.cleancodeCapability
    this.freshSession = config.session?.freshSession
    this.resume = config.session?.resume
    this.sessionRefCodec = config.session?.sessionRefCodec
    this.telemetry = config.telemetry
    this.detector =
      options.detector ??
      new NodeAgentProviderCommandDetector({
        executable: options.command ?? config.detectionExecutable ?? config.launch.executable,
        executableAliases: config.executableAliases,
        providerId: config.providerId,
        requiredExecutables: config.requiredExecutables
      })
    this.launcher = {
      createLaunchPlan: async (launchCommand) => {
        const profile = launchCommand.launchProfile ?? {
          executable: command,
          arguments: config.launch.defaultArguments,
          environment: config.launch.defaultEnvironment
        }
        if (config.session?.conflictsWithSession?.(profile.arguments)) {
          throw createAgentError(
            'AGENT_PROVIDER_ARGUMENTS_INVALID',
            'Provider launch arguments conflict with managed session selection.',
            { providerId: config.providerId }
          )
        }
        const session = launchCommand.providerSessionRef
          ? {
              args: this.resume?.createResumeArgs(launchCommand.providerSessionRef) ?? [],
              sessionRef: undefined
            }
          : ((await this.freshSession?.createFreshSession(
              profile,
              launchCommand.workspaceDirectory
            )) ?? {
              args: [],
              sessionRef: undefined
            })
        const capability =
          launchCommand.cleancodeMcp && this.cleancodeCapability
            ? await this.cleancodeCapability.inject({
                ...launchCommand.cleancodeMcp,
                artifacts: launchCommand.artifacts
              })
            : { args: [], env: {} }

        const telemetry = await this.telemetry?.prepare(launchCommand)

        return {
          args: [
            ...profile.arguments,
            ...session.args,
            ...capability.args,
            ...(telemetry?.args ?? [])
          ],
          env: {
            ELECTRON_RUN_AS_NODE: '1',
            PROMPT_EOL_MARK: '',
            ...createAgentProviderLoopbackEnvironment(),
            ...profile.environment,
            ...capability.env,
            ...telemetry?.env
          },
          executable: profile.executable,
          ...(session.sessionRef ? { providerSessionRefOnStarted: session.sessionRef } : {})
        }
      }
    }
  }
}
