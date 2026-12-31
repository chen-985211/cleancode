import type { TerminalSurface } from './terminalSurfaceTypes'
import type { TerminalScrollbackRows } from '../../application/dto/TerminalRuntimeSettings'
import {
  TerminalRetentionBudget,
  type TerminalForegroundCost,
  type TerminalMemoryPressure
} from './terminalRetentionBudget'
import type { TerminalZoomRasterPriority } from './terminalZoomRasterCoordinator'

export interface RetainedSurfaceLease {
  readonly viewId?: string
  readonly workspaceKey: string
  readonly priority: TerminalZoomRasterPriority | 'detached'
  readonly surface: TerminalSurface
  dispose(): void
  setScrollbackRows(rows: TerminalScrollbackRows): void
}

const inactiveLifetimeMs = 5 * 60_000
const priorityRank = { focused: 3, visible: 2, hidden: 1, detached: 0 }

/** Keep xterm painting accepted output at its last size without exposing pixels or input. */
export function createRetainedTerminalHost(
  document: Document,
  { width, height }: { width: number; height: number }
): HTMLDivElement {
  const host = document.createElement('div')
  host.setAttribute('inert', '')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = `position:fixed;left:0;top:0;opacity:0;pointer-events:none;contain:strict;width:${width}px;height:${height}px;`
  document.body.append(host)
  return host
}

interface RetainedSurface {
  readonly lease: RetainedSurfaceLease
  readonly since: number
  readonly ownerKey: string
}

/** One shared resource budget for mounted streams and detached projections. */
export class TerminalSurfaceRetention {
  private readonly entries = new Map<string, RetainedSurface>()
  private readonly budget = new TerminalRetentionBudget(() => this.scheduleTrim())
  private expiry?: ReturnType<typeof setTimeout>
  private trimQueued = false

  constructor(
    private readonly foreground: (promoting?: TerminalSurface) => TerminalForegroundCost
  ) {}

  updateMemoryPressure(pressure: TerminalMemoryPressure, pendingAgeMs: number): void {
    this.budget.update(pressure, pendingAgeMs)
  }

  take(key: string, ownerKey: string): RetainedSurfaceLease | undefined {
    for (const [otherKey, entry] of this.entries) {
      if (otherKey !== key && entry.ownerKey === ownerKey) this.evict(otherKey)
    }
    const entry = this.entries.get(key)
    if (!entry) return undefined
    this.entries.delete(key)
    this.scheduleTrim()
    return entry.lease
  }

  put(key: string, ownerKey: string, lease: RetainedSurfaceLease): void {
    this.evict(key)
    const entry = { lease, since: Date.now(), ownerKey }
    this.entries.set(key, entry)
    if (!this.expiry && this.shouldExpire(entry)) {
      this.expiry = setTimeout(() => this.trim(), inactiveLifetimeMs)
    }
    this.scheduleTrim()
  }

  scheduleTrim(): void {
    if (this.entries.size === 0) {
      this.clearExpiry()
      return
    }
    if (this.trimQueued) return
    this.trimQueued = true
    // React removes outgoing hosts before attaching incoming hosts in the same commit.
    // Let those incoming views claim their leases before enforcing the inactive budget.
    queueMicrotask(() => {
      this.trimQueued = false
      this.trim()
    })
  }

  private trim(promoting?: TerminalSurface): void {
    this.clearExpiry()
    const now = Date.now()
    for (const [key, entry] of this.entries) {
      if (now - entry.since >= inactiveLifetimeMs && this.shouldExpire(entry)) this.evict(key)
    }
    if (this.entries.size === 0) return
    // Snapshot priority before hiding the host. At equal priority give every workspace
    // a first view before any gets a second. Stable ties favor the most recent lease.
    const counts = new Map<string, number>()
    const ranked = [...this.entries]
      .reverse()
      .map(([key, { lease, since }]) => ({
        key,
        surface: lease.surface,
        aged: now - since >= inactiveLifetimeMs,
        detached: lease.priority === 'detached',
        workspace: lease.workspaceKey,
        rank: priorityRank[lease.priority]
      }))
      .sort((a, b) => b.rank - a.rank)
      .map((candidate) => {
        const index = counts.get(candidate.workspace) ?? 0
        counts.set(candidate.workspace, index + 1)
        return { ...candidate, index }
      })
      .sort((a, b) => b.rank - a.rank || a.index - b.index)
    const { releaseGraphics, victims } = this.budget.allocate(this.foreground(promoting), ranked)
    for (const key of victims.reverse()) this.evict(key)
    for (const { key, surface } of releaseGraphics) {
      if (!surface.releaseBackgroundGraphics?.(() => this.trim(surface))) this.evict(key)
    }
    // One deadline for the oldest expiring lease, based on when it left the
    // foreground. An incoming heartbeat never resets that age.
    for (const entry of this.entries.values()) {
      const remaining = entry.since + inactiveLifetimeMs - now
      if (remaining <= 0 || (!this.shouldExpire(entry) && !this.budget.ageGraphics)) continue
      this.expiry = setTimeout(() => this.trim(), remaining)
      break
    }
  }

  private shouldExpire(entry: RetainedSurface): boolean {
    return entry.lease.priority === 'detached' || this.budget.expireInactive
  }

  private clearExpiry(): void {
    clearTimeout(this.expiry)
    this.expiry = undefined
  }

  setScrollbackRows(rows: TerminalScrollbackRows): void {
    for (const entry of this.entries.values()) entry.lease.setScrollbackRows(rows)
  }

  dispose(): void {
    this.budget.dispose()
    this.clearExpiry()
    for (const key of this.entries.keys()) this.evict(key)
  }

  evict(key: string, expectedViewId?: string): void {
    const entry = this.entries.get(key)
    if (!entry || (expectedViewId !== undefined && entry.lease.viewId !== expectedViewId)) return
    this.entries.delete(key)
    if (!this.entries.size) this.clearExpiry()
    entry.lease.dispose()
  }
}
