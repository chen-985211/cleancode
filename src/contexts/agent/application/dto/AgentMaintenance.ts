import type { AgentProviderAvailability } from '../ports/AgentProviderContribution'

export type AgentMaintenanceAction = 'install' | 'update'
export type AgentMaintenanceCommand =
  | { readonly type: 'check' | 'refresh' }
  | { readonly type: AgentMaintenanceAction; readonly providerIds: readonly string[] }

export type AgentPackageSource = 'npm' | 'bun' | 'brew' | 'native' | 'manual' | 'custom'
export type AgentMaintenanceFailure =
  'timeout' | 'network' | 'permission' | 'runtime' | 'unchanged' | 'failed'

export interface AgentMaintenanceItem {
  readonly providerId: string
  readonly status: AgentProviderAvailability['status'] | 'checking' | 'timed_out' | 'unavailable'
  readonly phase: 'checking' | 'queued' | 'installing' | 'updating' | 'idle'
  readonly source: AgentPackageSource
  readonly version: string | null
  readonly latest: string | null
  readonly action: AgentMaintenanceAction | null
  readonly error: AgentMaintenanceFailure | null
}

export interface AgentMaintenanceSnapshot {
  readonly revision: number
  readonly items: readonly AgentMaintenanceItem[]
  /** Only emitted for a finished mutation, including a failed verification. */
  readonly changedProviderId?: string
}
