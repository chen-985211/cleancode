import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'

import type {
  AgentMaintenanceCommand,
  AgentMaintenanceItem,
  AgentMaintenanceSnapshot
} from '../../application/dto/AgentMaintenance'
import { AgentProviderCatalogContext } from './useAgentProviderCatalog'

// Coalesce navigation requests. The application still decides when to probe each CLI and release.
const checkIntervalMs = 30_000

interface MaintenanceView {
  readonly items: ReadonlyMap<string, AgentMaintenanceItem>
  readonly checking: boolean
  readonly refreshing: boolean
  readonly failed: boolean
}

export class AgentMaintenanceStore {
  private readonly listeners = new Set<() => void>()
  private unsubscribe?: () => void
  private lastCheck = -Infinity
  private revision = -1
  private state: MaintenanceView = {
    items: new Map(),
    checking: false,
    refreshing: false,
    failed: false
  }

  getState = () => this.state

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  check(): void {
    this.unsubscribe ??= window.cleancode?.onAgentMaintenanceChanged?.(this.accept)
    if (!this.state.failed && performance.now() - this.lastCheck < checkIntervalMs) return
    void this.send({ type: 'check' })
  }

  send = async (command: AgentMaintenanceCommand): Promise<void> => {
    const revision = this.revision
    if (command.type === 'refresh' || command.type === 'check') this.lastCheck = performance.now()
    if (command.type === 'refresh') this.update({ refreshing: true })
    try {
      const next = await window.cleancode!.manageAgentProviders(command)
      this.accept(next)
      if (next.revision === this.revision && this.state.failed) this.update({ failed: false })
    } catch {
      if (command.type !== 'check' || revision === this.revision) this.update({ failed: true })
    } finally {
      if (command.type === 'refresh' && (this.state.failed || !this.state.checking)) {
        this.update({ refreshing: false })
      }
    }
  }

  dispose(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.listeners.clear()
  }

  private accept = (next: AgentMaintenanceSnapshot): void => {
    if (next.revision <= this.revision) return
    this.revision = next.revision
    const items = new Map<string, AgentMaintenanceItem>()
    for (const item of next.items) {
      const previous = this.state.items.get(item.providerId)
      // Local inspection can finish before the release lookup. Keep matching details until
      // the final answer, but never carry them across a change in installation or version.
      const keepDetails =
        item.phase === 'checking' &&
        previous?.status === item.status &&
        (!item.version || previous.version === item.version)
      items.set(item.providerId, keepDetails ? { ...previous, phase: 'checking' } : item)
    }
    const checking = next.items.some((item) => item.phase === 'checking')
    this.update({ items, checking, refreshing: this.state.refreshing && checking, failed: false })
  }

  private update(patch: Partial<MaintenanceView>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }
}

export const AgentMaintenanceContext = createContext<AgentMaintenanceStore | null>(null)

export function useAgentSettingsPreload(open: boolean) {
  const catalog = useContext(AgentProviderCatalogContext)
  const maintenance = useContext(AgentMaintenanceContext)
  useEffect(() => {
    if (!open) return
    catalog?.ensure()
    maintenance?.check()
  }, [open, catalog, maintenance])
}

export function useAgentMaintenance(ready: boolean) {
  const shared = useContext(AgentMaintenanceContext)
  const [local] = useState(() => new AgentMaintenanceStore())
  const store = shared ?? local
  const state = useSyncExternalStore(store.subscribe, store.getState)
  useEffect(() => {
    if (ready) store.check()
    return () => {
      if (!shared) store.dispose()
    }
  }, [ready, shared, store])

  const updates = Array.from(state.items.values())
    .filter(
      (item) => item.action === 'update' && (item.phase === 'idle' || item.phase === 'checking')
    )
    .map((item) => item.providerId)
  return { ...state, updates, send: store.send }
}
