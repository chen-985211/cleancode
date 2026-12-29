import type { TerminalScrollbackRows } from '../../application/dto/TerminalRuntimeSettings'
import type { TerminalZoomRasterPriority } from './terminalZoomRasterCoordinator'

interface RetainableSurface {
  readonly workspaceKey: string
  readonly priority: TerminalZoomRasterPriority | 'detached'
  dispose(): void
  setScrollbackRows(rows: TerminalScrollbackRows): void
}

const retainedSurfaceLimit = 6
const retainedSurfaceLifetimeMs = 5 * 60_000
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

interface RetainedSurface<Surface> {
  readonly surface: Surface
  readonly timer: ReturnType<typeof setTimeout>
  readonly ownerKey: string
}

/** One shared count/age budget for mounted streams and detached projections. */
export class TerminalSurfaceRetention<Surface extends RetainableSurface> {
  private readonly entries = new Map<string, RetainedSurface<Surface>>()
  private trimQueued = false

  take(key: string, ownerKey: string): Surface | undefined {
    for (const [otherKey, entry] of this.entries) {
      if (otherKey !== key && entry.ownerKey === ownerKey) this.evict(otherKey)
    }
    const entry = this.entries.get(key)
    if (!entry) return undefined
    clearTimeout(entry.timer)
    this.entries.delete(key)
    return entry.surface
  }

  put(key: string, ownerKey: string, surface: Surface): void {
    this.evict(key)
    const timer = setTimeout(() => this.evict(key), retainedSurfaceLifetimeMs)
    this.entries.set(key, { surface, timer, ownerKey })
    if (this.trimQueued) return
    this.trimQueued = true
    // React removes outgoing hosts before attaching incoming hosts in the same commit.
    // Let those incoming views claim their leases before enforcing the inactive budget.
    queueMicrotask(() => {
      this.trimQueued = false
      if (this.entries.size > retainedSurfaceLimit) this.trim()
    })
  }

  private trim(): void {
    // Snapshot priority before hiding the host. At equal priority give every workspace
    // a first view before any gets a second. Stable ties favor the most recent lease.
    const counts = new Map<string, number>()
    const ranked = [...this.entries]
      .reverse()
      .map(([key, { surface }]) => ({
        key,
        workspace: surface.workspaceKey,
        rank: priorityRank[surface.priority]
      }))
      .sort((a, b) => b.rank - a.rank)
      .map((candidate) => {
        const index = counts.get(candidate.workspace) ?? 0
        counts.set(candidate.workspace, index + 1)
        return { ...candidate, index }
      })
      .sort((a, b) => b.rank - a.rank || a.index - b.index)
    for (const { key } of ranked.slice(retainedSurfaceLimit).reverse()) this.evict(key)
  }

  setScrollbackRows(rows: TerminalScrollbackRows): void {
    for (const entry of this.entries.values()) entry.surface.setScrollbackRows(rows)
  }

  dispose(): void {
    for (const key of this.entries.keys()) this.evict(key)
  }

  evict(key: string): void {
    const entry = this.entries.get(key)
    if (!entry) return
    this.entries.delete(key)
    clearTimeout(entry.timer)
    entry.surface.dispose()
  }
}
