import type {
  AgentProviderAvailability,
  AgentProviderContribution,
  AgentProviderLaunchProfile
} from '../ports/AgentProviderContribution'
import type { AgentProviderPreferencesRepository } from '../ports/AgentProviderPreferencesRepository'
import type { AgentProviderOverrideSnapshot } from '../../domain/aggregates/AgentProviderPreferences'
import { usesCustomProviderExecutable } from './AgentProviderLaunchProfileResolver'
import type {
  AgentProviderDetectionEnvironmentPort,
  PrepareAgentProviderDetectionEnvironmentOptions
} from '../ports/AgentProviderDetectionEnvironmentPort'
import type { AgentProviderRegistryPort } from '../ports/AgentProviderRegistryPort'
import type { CreatableAgentProviderSnapshot } from '../dto/AgentProviderDiscoverySnapshot'

export interface InspectAgentProviderOptions extends PrepareAgentProviderDetectionEnvironmentOptions {
  readonly launchProfile?: AgentProviderLaunchProfile
  readonly workingDirectory?: string
}

interface CachedInspection {
  completedAt: number | null
  readonly promise: Promise<AgentProviderAvailability>
}

interface CachedPreparation {
  pending: boolean
  readonly promise: Promise<void>
}

const inheritedDetectionEnvironment: AgentProviderDetectionEnvironmentPort = {
  prepare: async () => undefined
}

export class AgentProviderAvailabilityService {
  private readonly inspections = new Map<string, CachedInspection>()
  private preparation: CachedPreparation | null = null

  constructor(
    private readonly providers: AgentProviderRegistryPort,
    private readonly environment: AgentProviderDetectionEnvironmentPort = inheritedDetectionEnvironment,
    private readonly preferences?: AgentProviderPreferencesRepository
  ) {}

  async discoverCreatableProviders(
    options: InspectAgentProviderOptions = {}
  ): Promise<readonly CreatableAgentProviderSnapshot[]> {
    await this.prepareEnvironment(options)
    const descriptors = this.providers.listDescriptors()
    const overrides = (await this.preferences?.load())?.providerOverrides
    const availability = await Promise.all(
      descriptors.map((descriptor) =>
        this.inspectPrepared(
          this.providers.require(descriptor.id),
          options,
          overrides?.[descriptor.id]
        )
      )
    )

    return descriptors.flatMap((descriptor, index) => {
      const providerAvailability = availability[index]
      return providerAvailability?.status === 'installed'
        ? [{ availability: providerAvailability, descriptor }]
        : []
    })
  }

  async inspect(
    providerId: string,
    options: InspectAgentProviderOptions & { readonly maxAgeMs?: number } = {}
  ): Promise<AgentProviderAvailability> {
    const provider = this.providers.require(providerId)
    const completedAt = this.inspections.get(providerId)?.completedAt
    const expired =
      options.maxAgeMs !== undefined &&
      completedAt != null &&
      Date.now() - completedAt >= options.maxAgeMs
    const request = expired ? { ...options, refresh: true } : options
    await this.prepareEnvironment(request)
    const override = options.launchProfile
      ? undefined
      : (await this.preferences?.load())?.providerOverrides[providerId]
    return this.inspectPrepared(provider, request, override)
  }

  private inspectPrepared(
    { descriptor, detector }: AgentProviderContribution,
    options: InspectAgentProviderOptions,
    override?: AgentProviderOverrideSnapshot
  ): Promise<AgentProviderAvailability> {
    const providerId = descriptor.id
    const launch = descriptor.launch
    const profile =
      options.launchProfile ??
      (override &&
        launch && {
          executable: override.executable ?? launch.executable,
          environment: { ...launch.defaultEnvironment, ...override.environment }
        })
    if (
      profile &&
      detector.inspectLaunch &&
      usesCustomProviderExecutable(profile, launch?.executable)
    ) {
      return this.inspectSafely(providerId, () =>
        detector.inspectLaunch!(profile, options.workingDirectory)
      )
    }
    const cached = this.inspections.get(providerId)
    if (cached && (!options.refresh || cached.completedAt === null)) return cached.promise

    const entry: CachedInspection = {
      completedAt: null,
      promise: this.inspectSafely(providerId, () => this.providers.inspect(providerId))
    }
    this.inspections.set(providerId, entry)
    void entry.promise.then(
      () => this.markInspectionSettled(providerId, entry),
      () => this.markInspectionSettled(providerId, entry)
    )
    return entry.promise
  }

  private async inspectSafely(
    providerId: string,
    inspect: () => Promise<AgentProviderAvailability>
  ): Promise<AgentProviderAvailability> {
    try {
      const availability = await inspect()
      if (availability.providerId !== providerId) {
        return temporarilyUnavailable(providerId, 'invalid_output')
      }
      return availability
    } catch {
      return temporarilyUnavailable(providerId, 'command_failed')
    }
  }

  private markInspectionSettled(providerId: string, entry: CachedInspection): void {
    if (this.inspections.get(providerId) === entry) entry.completedAt = Date.now()
  }

  private prepareEnvironment(options: InspectAgentProviderOptions): Promise<void> {
    const cached = this.preparation
    if (cached && (!options.refresh || cached.pending)) return cached.promise

    let preparation: Promise<void>
    try {
      preparation = Promise.resolve(
        this.environment.prepare(options.refresh === undefined ? {} : { refresh: options.refresh })
      )
    } catch {
      preparation = Promise.resolve()
    }
    const entry: CachedPreparation = {
      pending: true,
      promise: preparation.catch(() => undefined)
    }
    this.preparation = entry
    void entry.promise.then(() => {
      if (this.preparation === entry) entry.pending = false
    })
    return entry.promise
  }
}

function temporarilyUnavailable(
  providerId: string,
  reason: Extract<
    AgentProviderAvailability,
    { readonly status: 'temporarily_unavailable' }
  >['reason']
): AgentProviderAvailability {
  return {
    providerId,
    reason,
    status: 'temporarily_unavailable',
    version: null
  }
}
