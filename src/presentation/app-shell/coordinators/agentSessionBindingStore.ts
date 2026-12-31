import type {
  AgentRuntimeChangedEvent,
  AgentSessionSnapshot,
  AgentTerminalViewIdentity
} from '../../../contexts/agent/application/dto/AgentSessionProtocol'
import type { WorkspaceAgentSnapshot } from '../../../contexts/agent/application/dto/WorkspaceAgentSnapshot'
import { applyAgentRuntimeEvent } from '../../../contexts/agent/presentation/view-models/agentRuntimeReconciliation'
import {
  createTerminalSurfaceKey,
  type TerminalSurfaceRegistry
} from '../../../contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'
import type { TerminalScrollBookmark } from '../../../contexts/run/presentation/terminal-surface/terminalSurfacePresentation'

export interface AgentSessionBinding {
  readonly agentName: string
  readonly session: AgentSessionSnapshot
  readonly workspaceKey: string
}

function liveIdentity(session: AgentSessionSnapshot) {
  const { status, viewIdentity } = session.runtime.terminal
  return status === 'running' &&
    viewIdentity?.owner.kind === 'agent' &&
    viewIdentity.owner.id === session.agentId &&
    viewIdentity.projectId === session.projectId &&
    viewIdentity.workspaceId === session.workspaceId
    ? viewIdentity
    : null
}

interface LiveBinding extends AgentSessionBinding {
  readonly identity: AgentTerminalViewIdentity
  readonly scroll: TerminalScrollBookmark
}

function matches(current: LiveBinding, identity: AgentTerminalViewIdentity): boolean {
  return createTerminalSurfaceKey(current.identity) === createTerminalSurfaceKey(identity)
}

/** One projection per live Agent. Never own an xterm, output buffer or view lease here. */
export class AgentSessionBindingStore {
  private readonly bindings = new Map<string, LiveBinding>()

  private listedTitles: ReadonlyMap<string, string | undefined> = new Map()
  private readonly titleListeners = new Set<() => void>()
  private titles = new Map<string, { providerId: string; title?: string }>()
  readonly getTitles = (): ReadonlyMap<string, { providerId: string; title?: string }> =>
    this.titles
  readonly subscribeTitles = (notify: () => void) => {
    this.titleListeners.add(notify)
    return () => this.titleListeners.delete(notify)
  }

  // A stopped terminal has no live binding, but its last title (including a
  // clear on /resume) is newer than the workbench snapshot that launched it.
  retainListedTitles(listed: ReadonlyMap<string, string | undefined>): void {
    const previous = this.listedTitles
    this.listedTitles = listed
    let next: typeof this.titles | undefined
    for (const key of this.titles.keys()) {
      if (this.bindings.has(key) || (listed.has(key) && listed.get(key) === previous.get(key)))
        continue
      next ??= new Map(this.titles)
      next.delete(key)
    }
    if (next) {
      this.titles = next
      for (const notify of this.titleListeners) notify()
    }
  }

  private publishTitle(key: string, current?: AgentSessionSnapshot): void {
    const previous = this.titles.get(key)
    if (
      previous?.providerId === current?.providerId &&
      previous?.title === current?.runtime.binding.title
    )
      return
    this.titles = new Map(this.titles)
    if (current)
      this.titles.set(key, { providerId: current.providerId, title: current.runtime.binding.title })
    else this.titles.delete(key)
    for (const notify of this.titleListeners) notify()
  }

  constructor(private readonly surfaces: Pick<TerminalSurfaceRegistry, 'forget'>) {}

  read(workspaceKey: string, agent: WorkspaceAgentSnapshot): AgentSessionBinding | null {
    const binding = this.bindings.get(workspaceKey)
    if (!binding) return null
    const { session } = binding
    return session.agentId === agent.agentId &&
      session.projectId === agent.projectId &&
      session.workspaceId === agent.workspaceId &&
      session.providerId === agent.providerId
      ? binding
      : null
  }

  scrollBookmark(
    workspaceKey: string,
    identity: AgentTerminalViewIdentity
  ): TerminalScrollBookmark | undefined {
    const binding = this.bindings.get(workspaceKey)
    return binding && matches(binding, identity) ? binding.scroll : undefined
  }

  remember(binding: AgentSessionBinding): void {
    const previous = this.bindings.get(binding.workspaceKey)
    const identity = liveIdentity(binding.session)
    const unchanged =
      previous &&
      identity &&
      previous.session.sessionId === binding.session.sessionId &&
      matches(previous, identity)
    if (unchanged && previous.session.runtime.revision > binding.session.runtime.revision) return
    if (previous && !unchanged) this.invalidate(previous)
    if (identity) {
      this.bindings.set(binding.workspaceKey, {
        ...binding,
        identity,
        scroll: unchanged ? previous.scroll : {}
      })
      this.publishTitle(binding.workspaceKey, binding.session)
    }
  }

  invalidate(binding: AgentSessionBinding): void {
    const current = this.bindings.get(binding.workspaceKey)
    const identity = liveIdentity(binding.session)
    if (
      !current ||
      !identity ||
      current.session.sessionId !== binding.session.sessionId ||
      !matches(current, identity)
    )
      return
    this.bindings.delete(binding.workspaceKey)
    if (!this.listedTitles.has(binding.workspaceKey)) this.publishTitle(binding.workspaceKey)
    this.surfaces.forget(current.identity)
  }

  accept(event: AgentRuntimeChangedEvent): void {
    for (const binding of this.bindings.values()) {
      if (binding.session.agentId !== event.agentId) continue
      const session = applyAgentRuntimeEvent(binding.session, event)
      if (session === binding.session) continue
      // Only an attached console can establish a binding for a new terminal generation.
      const identity = liveIdentity(session)
      if (!identity || !matches(binding, identity)) {
        if (this.listedTitles.has(binding.workspaceKey))
          this.publishTitle(binding.workspaceKey, session)
        this.invalidate(binding)
      } else {
        this.bindings.set(binding.workspaceKey, { ...binding, session })
        this.publishTitle(binding.workspaceKey, session)
      }
    }
  }
}
