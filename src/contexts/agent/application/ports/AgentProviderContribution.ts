import type { AgentToolCategories } from '../../domain/value-objects/AgentToolCategories'
import type { ProviderSessionRefSnapshot } from '../../domain/value-objects/ProviderSessionRef'
import type { AgentActivityStatus } from '../dto/AgentSessionProtocol'
import type { AgentMessageWakeupPort } from './AgentMessageDeliveryPort'

interface AgentProviderCapabilities {
  /** Native composer feedback after pasting one local image file. */
  readonly imagePasteLabel?: '[Image #n]' | '[Image n]'
  readonly nativeMessages?: boolean
  readonly initialPrompt?: boolean
  readonly activityTracking: boolean
  readonly cleancodeMcp: boolean
  readonly launchInstructions: boolean
  readonly resume: boolean
  readonly sessionIdentityCapture: boolean
  readonly sessionRefCodec: boolean
}

interface AgentProviderIconPath {
  readonly d: string
  readonly fill?: 'currentColor' | `#${string}` | `url(#${string})`
  readonly fillRule?: 'evenodd' | 'nonzero'
  readonly transform?: string
}

interface AgentProviderIconLinearGradient {
  readonly id: string
  readonly stops: readonly {
    readonly offset: string
    readonly stopColor: string
  }[]
  readonly x1: string
  readonly x2: string
  readonly y1: string
  readonly y2: string
}

interface AgentProviderVectorIcon {
  readonly linearGradients?: readonly AgentProviderIconLinearGradient[]
  readonly paths: readonly AgentProviderIconPath[]
  readonly viewBox: string
}

interface AgentProviderRasterIcon {
  readonly imageDataUrl: `data:image/png;base64,${string}`
  readonly imageType: 'png'
}

export type AgentProviderIcon = AgentProviderVectorIcon | AgentProviderRasterIcon

export interface AgentProviderPermissionConfiguration {
  readonly arguments?: readonly string[]
  readonly environment?: Readonly<Record<string, string>>
}

export interface AgentProviderLaunchConfiguration {
  readonly defaultArguments: readonly string[]
  readonly defaultEnvironment: Readonly<Record<string, string>>
  readonly executable: string
  readonly permission?: AgentProviderPermissionConfiguration
}

export interface AgentProviderLaunchProfile {
  readonly arguments: readonly string[]
  readonly environment: Readonly<Record<string, string>>
  readonly executable: string
}

export interface AgentProviderDescriptor {
  readonly capabilities: AgentProviderCapabilities
  readonly displayName: string
  readonly documentationUrl?: string
  readonly icon: AgentProviderIcon
  readonly id: string
  /** Verified CLI truecolor equivalents for a given SGR role, as 24-bit sRGB. */
  readonly terminalColorPairs?: readonly {
    readonly role: 'foreground' | 'background'
    readonly dark: number
    readonly light: number
  }[]
  readonly launch?: AgentProviderLaunchConfiguration
}

export type AgentProviderAvailability =
  | {
      readonly providerId: string
      readonly status: 'installed'
      readonly version: string
    }
  | {
      readonly installCommand: string
      readonly minimumVersion: string
      readonly providerId: string
      readonly status: 'upgrade_required'
      readonly version: string
    }
  | {
      readonly installCommand?: string
      readonly providerId: string
      readonly reason: 'not_found'
      readonly status: 'missing'
      readonly version: null
    }
  | {
      readonly providerId: string
      readonly reason: 'command_failed' | 'invalid_output' | 'permission_denied' | 'timed_out'
      readonly status: 'temporarily_unavailable'
      readonly version: null
    }

export interface AgentProviderDetector {
  dispose?(): Promise<void>
  inspect(): Promise<AgentProviderAvailability>
  inspectLaunch?(
    profile: Pick<AgentProviderLaunchProfile, 'executable' | 'environment'>,
    workingDirectory?: string
  ): Promise<AgentProviderAvailability>
}

export interface AgentRuntimeArtifact {
  dispose(): Promise<void>
}

interface AgentLaunchArtifactRegistrar {
  track<TArtifact extends AgentRuntimeArtifact>(label: string, artifact: TArtifact): TArtifact
}

export interface AgentLaunchPlan {
  /** The Provider's optional activity hook must report before an initial status is known. */
  readonly waitForActivitySignal?: boolean
  readonly workingDirectory?: string
  readonly args: readonly string[]
  /** Set only when the Provider confirms the prior conversation has no saved record. */
  readonly discardProviderSessionRef?: boolean
  readonly env: Readonly<Record<string, string>>
  readonly executable: string
  readonly gracefulShutdown?: {
    /** Bounded Provider-owned cleanup after native input fails, before stopping the PTY. */
    readonly onTimeout?: () => Promise<void>
    readonly inputIntervalMs: number
    readonly inputs: readonly string[]
    readonly timeoutMs: number
  }
  readonly onTerminalTitleChanged?: (title: string) => void
  readonly providerSessionRefOnStarted?: ProviderSessionRefSnapshot
}

export interface CreateAgentLaunchPlanCommand {
  readonly messageDelivery?: (wakeup: AgentMessageWakeupPort | null) => void
  readonly providerVersion?: string
  readonly initialPrompt?: string
  readonly artifacts: AgentLaunchArtifactRegistrar
  readonly cleancodeMcp?: {
    readonly toolCategories?: AgentToolCategories
    readonly bearerToken: string
    readonly serverUrl: string
  }
  readonly launchProfile?: AgentProviderLaunchProfile
  readonly onActivityChanged?: (activity: AgentActivityStatus) => void
  readonly onExecutionDirectoryChanged?: (
    directory: string,
    isCurrent?: () => boolean
  ) => Promise<boolean>
  readonly onProviderSessionIdentified: (sessionRef: ProviderSessionRefSnapshot) => void
  readonly onConversationTitle?: (ref: ProviderSessionRefSnapshot, title: string) => void
  /** The current CLI switched to a conversation that has no durable reference yet. */
  readonly onProviderSessionCleared?: () => void
  readonly onTurnCompleted?: () => void
  readonly providerSessionRef?: ProviderSessionRefSnapshot
  readonly workspaceDirectory: string
}

export interface AgentLaunchPlanner {
  createLaunchPlan(command: CreateAgentLaunchPlanCommand): Promise<AgentLaunchPlan>
}

export interface AgentResumeStrategy {
  createResumeArgs(sessionRef: ProviderSessionRefSnapshot): readonly string[]
}

interface AgentFreshSession {
  readonly args: readonly string[]
  readonly sessionRef: ProviderSessionRefSnapshot
}

export interface AgentFreshSessionStrategy {
  /** Some CLIs allocate their own identifier before the interactive launch. */
  createFreshSession(
    profile: AgentProviderLaunchProfile,
    workspaceDirectory: string
  ): AgentFreshSession | Promise<AgentFreshSession>
}

export interface AgentProviderSessionRefCodec {
  parse(sessionRef: ProviderSessionRefSnapshot): ProviderSessionRefSnapshot
}

export interface AgentTelemetryContribution {
  readonly signals: {
    readonly activity: boolean
    readonly sessionIdentity: boolean
  }
  prepare(command: {
    readonly artifacts: AgentLaunchArtifactRegistrar
    readonly onActivityChanged?: (activity: AgentActivityStatus) => void
    readonly onExecutionDirectoryChanged?: (
      directory: string,
      isCurrent?: () => boolean
    ) => Promise<boolean>
    readonly onProviderSessionIdentified: (sessionRef: ProviderSessionRefSnapshot) => void
    readonly onConversationTitle?: CreateAgentLaunchPlanCommand['onConversationTitle']
    readonly onProviderSessionCleared?: () => void
    readonly onTurnCompleted?: () => void
    readonly workspaceDirectory: string
  }): Promise<{
    readonly args: readonly string[]
    readonly env: Readonly<Record<string, string>>
    readonly onTerminalTitleChanged?: (title: string) => void
  }>
}

export interface AgentCapabilityInjector {
  inject(command: {
    readonly artifacts: AgentLaunchArtifactRegistrar
    readonly toolCategories?: AgentToolCategories
    readonly bearerToken: string
    readonly serverUrl: string
  }):
    | Promise<{
        readonly args: readonly string[]
        readonly env: Readonly<Record<string, string>>
      }>
    | {
        readonly args: readonly string[]
        readonly env: Readonly<Record<string, string>>
      }
}

export interface AgentProviderContribution {
  readonly cleancodeCapability?: AgentCapabilityInjector
  readonly descriptor: AgentProviderDescriptor
  readonly detector: AgentProviderDetector
  readonly freshSession?: AgentFreshSessionStrategy
  readonly launcher: AgentLaunchPlanner
  readonly resume?: AgentResumeStrategy
  readonly sessionRefCodec?: AgentProviderSessionRefCodec
  readonly telemetry?: AgentTelemetryContribution
}
