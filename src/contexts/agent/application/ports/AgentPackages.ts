import type {
  AgentMaintenanceAction,
  AgentMaintenanceFailure,
  AgentPackageSource
} from '../dto/AgentMaintenance'

export interface AgentPackageTarget {
  readonly id: string
  readonly executable: string
}

export interface AgentPackageLocal {
  readonly source: AgentPackageSource
  readonly version: string | null
  /** Main process only. Never requested by or returned to a renderer. */
  readonly location?: string
}

export interface AgentPackages {
  local(
    target: AgentPackageTarget,
    installed: boolean,
    knownVersion: string | null,
    signal: AbortSignal
  ): Promise<AgentPackageLocal>
  latest(id: string, source: AgentPackageSource, signal: AbortSignal): Promise<string | null>
  apply(
    id: string,
    local: AgentPackageLocal,
    action: AgentMaintenanceAction,
    signal: AbortSignal
  ): Promise<void>
}

export class AgentPackageFailure extends Error {
  constructor(readonly reason: AgentMaintenanceFailure) {
    super(reason)
  }
}
