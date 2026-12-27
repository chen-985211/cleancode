import type { AgentProviderPreferencesSnapshot } from '../../domain/aggregates/AgentProviderPreferences'
import type {
  AgentMaintenanceAction,
  AgentMaintenanceCommand,
  AgentMaintenanceItem,
  AgentMaintenanceSnapshot,
  AgentPackageSource
} from '../dto/AgentMaintenance'
import type { AgentProviderAvailability } from '../ports/AgentProviderContribution'
import {
  AgentPackageFailure,
  type AgentPackageLocal,
  type AgentPackages,
  type AgentPackageTarget
} from '../ports/AgentPackages'
import { usesCustomProviderExecutable } from '../services/AgentProviderLaunchProfileResolver'
import { newerProviderVersion, providerVersion } from '../services/AgentProviderVersion'

const checkIntervalMs = 60_000

interface Dependencies {
  readonly providers: readonly AgentPackageTarget[]
  readonly inspect: (
    id: string,
    options: { readonly maxAgeMs: number } | { readonly refresh: true }
  ) => Promise<AgentProviderAvailability>
  readonly preferences: () => Promise<AgentProviderPreferencesSnapshot>
  readonly packages: AgentPackages
  readonly publish: (snapshot: AgentMaintenanceSnapshot) => void
}

interface Release {
  readonly version: string | null
  readonly expires: number
}

function initialItem(providerId: string): AgentMaintenanceItem {
  return {
    providerId,
    status: 'checking',
    phase: 'checking',
    version: null,
    latest: null,
    action: null,
    error: null,
    source: 'manual'
  }
}

function eligible(item: AgentMaintenanceItem): AgentMaintenanceAction | null {
  if (item.source === 'manual' || item.source === 'custom') return null
  if (item.status === 'missing') return 'install'
  if (item.status !== 'installed' && item.status !== 'upgrade_required') return null
  if (item.version && item.latest && newerProviderVersion(item.version, item.latest))
    return 'update'
  return null
}

type Job = {
  target: AgentPackageTarget
  action: AgentMaintenanceAction
  previous: AgentMaintenanceItem
}

/** One ephemeral, application-wide queue. Discovery/launch never waits for release checks. */
export class ManageAgentProvidersUseCase {
  private readonly items = new Map<string, AgentMaintenanceItem>()
  private readonly locations = new Map<string, string | undefined>()
  private readonly releases = new Map<string, Release>()
  private readonly inspections = new Map<string, symbol>()
  private readonly queue: Job[] = []
  private readonly lifetime = new AbortController()
  private running: Promise<void> | null = null
  private revision = 0
  private checkedAt: number | null = null

  constructor(private readonly deps: Dependencies) {
    for (const { id } of deps.providers) this.items.set(id, initialItem(id))
  }

  snapshot(): AgentMaintenanceSnapshot {
    return { revision: this.revision, items: Array.from(this.items.values()) }
  }

  execute(command: AgentMaintenanceCommand): AgentMaintenanceSnapshot {
    if (this.lifetime.signal.aborted) return this.snapshot()
    if ('providerIds' in command) {
      for (const target of this.deps.providers) {
        const previous = this.items.get(target.id)!
        if (
          !command.providerIds.includes(target.id) ||
          previous.phase !== 'idle' ||
          previous.action !== command.type
        )
          continue
        this.queue.push({ target, action: command.type, previous })
        this.patch(target.id, { phase: 'queued', error: null })
      }
      if (!this.running && this.queue.length) this.running = this.drain()
    } else if (
      command.type === 'refresh' ||
      this.checkedAt === null ||
      Date.now() - this.checkedAt >= checkIntervalMs
    ) {
      this.checkedAt = Date.now()
      for (const target of this.deps.providers) {
        const item = this.items.get(target.id)!
        if (item.phase === 'idle' || item.phase === 'checking')
          void this.inspect(target, command.type)
      }
    }
    return this.snapshot()
  }

  async dispose(): Promise<void> {
    this.queue.length = 0
    this.lifetime.abort()
    await this.running
  }

  private patch(id: string, patch: Partial<AgentMaintenanceItem>, completed = false): void {
    if (this.lifetime.signal.aborted) return
    this.items.set(id, { ...this.items.get(id)!, ...patch })
    this.revision++
    this.deps.publish({ ...this.snapshot(), ...(completed ? { changedProviderId: id } : {}) })
  }

  private async local(
    target: AgentPackageTarget,
    result: AgentProviderAvailability
  ): Promise<AgentPackageLocal> {
    const version = providerVersion(result.version)
    const { providerOverrides } = await this.deps.preferences()
    const override = providerOverrides[target.id]
    if (
      override &&
      usesCustomProviderExecutable(
        {
          executable: override.executable ?? target.executable,
          environment: override.environment
        },
        target.executable
      )
    )
      return { source: 'custom', version }
    return this.deps.packages.local(
      target,
      result.status !== 'missing',
      version,
      this.lifetime.signal
    )
  }

  private async inspect(
    target: AgentPackageTarget,
    mode: 'check' | 'refresh' | 'verify',
    job?: Job
  ): Promise<void> {
    const { id } = target
    const token = Symbol()
    this.inspections.set(id, token)
    const current = () => this.inspections.get(id) === token && !this.lifetime.signal.aborted
    if (!job) this.patch(id, { phase: 'checking', error: null })
    let item: AgentMaintenanceItem = { ...initialItem(id), status: 'unavailable' }
    try {
      const result = await this.deps.inspect(
        id,
        mode === 'check' ? { maxAgeMs: checkIntervalMs } : { refresh: true }
      )
      if (!current()) return
      const status =
        result.status === 'temporarily_unavailable' && result.reason === 'timed_out'
          ? 'timed_out'
          : result.status
      item = { ...item, status, version: providerVersion(result.version) }
      if (!job) this.patch(id, item)
      if (result.status !== 'temporarily_unavailable') {
        const local = await this.local(target, result)
        if (!current()) return
        this.locations.set(id, local.location)
        item = {
          ...item,
          source: local.source,
          version: providerVersion(local.version) ?? item.version
        }
        if (result.status !== 'missing' && local.source !== 'custom' && local.source !== 'manual') {
          if (!job) this.patch(id, item)
          item = {
            ...item,
            latest: await this.latest(id, local.source, mode === 'refresh', current)
          }
        }
      }
    } catch {
      // A package or version probe cannot override a successful availability probe.
    }
    if (!current()) return
    const action = eligible(item)
    const verified =
      !job ||
      (item.status === 'installed' &&
        (job.action === 'install' ||
          (job.previous.version &&
            item.version &&
            newerProviderVersion(job.previous.version, item.version))))
    this.patch(
      id,
      { ...item, action, phase: 'idle', error: verified ? null : 'unchanged' },
      Boolean(job)
    )
  }

  private async latest(
    id: string,
    source: AgentPackageSource,
    fresh: boolean,
    current: () => boolean
  ): Promise<string | null> {
    const key = id + '/' + source
    const cached = this.releases.get(key)
    if (!fresh && cached && Date.now() < cached.expires) return cached.version
    const release = await this.deps.packages
      .latest(id, source, this.lifetime.signal)
      .catch(() => null)
    const version = providerVersion(release)
    if (current())
      this.releases.set(key, { version, expires: Date.now() + (version ? 3_600_000 : 120_000) })
    return version
  }

  private async drain(): Promise<void> {
    try {
      while (this.queue.length && !this.lifetime.signal.aborted) {
        const job = this.queue.shift()!
        const { target, action, previous } = job
        const { id } = target
        this.patch(id, { phase: action === 'install' ? 'installing' : 'updating' })
        try {
          // Preferences and installation channels may have changed since the row was rendered.
          const result = await this.deps.inspect(id, { refresh: true })
          if (result.status !== previous.status) {
            await this.inspect(target, 'verify')
            continue
          }
          const local = await this.local(target, result)
          if (
            local.source !== previous.source ||
            local.location !== this.locations.get(id) ||
            (action === 'update' &&
              (providerVersion(local.version) ?? providerVersion(result.version)) !==
                previous.version)
          ) {
            await this.inspect(target, 'verify')
            continue
          }
          const signal = this.lifetime.signal
          if (signal.aborted) return
          await this.deps.packages.apply(id, local, action, signal)
          if (!signal.aborted) await this.inspect(target, 'verify', job)
        } catch (error) {
          this.patch(
            id,
            {
              phase: 'idle',
              error: error instanceof AgentPackageFailure ? error.reason : 'failed'
            },
            true
          )
        }
      }
    } finally {
      this.running = null
    }
  }
}
