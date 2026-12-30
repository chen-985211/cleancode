import { createAgentError } from '../errors/AgentErrors'

import type { AgentSessionRepository } from '../ports/AgentSessionRepository'
import type { AgentProviderRegistryPort } from '../ports/AgentProviderRegistryPort'
import { AgentSession } from '../../domain/aggregates/AgentSession'
import { conversationTitle } from '../../domain/value-objects/ConversationTitle'
import {
  sameProviderSession,
  type ProviderSessionRefSnapshot
} from '../../domain/value-objects/ProviderSessionRef'
import { transitionAgentRuntime, type ManagedAgentSession } from './AgentSessionRuntimeState'

export class AgentProviderSessionPersistenceCoordinator {
  private readonly lanes = new WeakMap<ManagedAgentSession, PersistenceLane>()
  private readonly pending = new Set<Promise<void>>()

  constructor(
    private readonly repository: AgentSessionRepository,
    private readonly providers: AgentProviderRegistryPort
  ) {}

  persist(
    session: ManagedAgentSession,
    sessionRefSnapshot: ProviderSessionRefSnapshot | null,
    providerLaunchGeneration: number,
    executionDirectory: string | null = session.executionDirectory ?? null
  ): void {
    if (!session.shouldPersist) return
    let sessionRef
    try {
      sessionRef = sessionRefSnapshot
        ? this.providers.parseSessionRef(session.providerId, sessionRefSnapshot)
        : null
    } catch {
      transitionAgentRuntime(session, { binding: 'persistence_failed' })
      return
    }
    const lane = this.resolveLane(session, providerLaunchGeneration)
    const identity = bindingIdentity(sessionRef?.toSnapshot() ?? null, executionDirectory)
    if (lane.latestIdentity === identity) return

    const changed = !sameProviderSession(lane.latestSessionRef, sessionRef)
    if (changed) lane.hasProviderTitle = false
    lane.latestIdentity = identity
    lane.latestSessionRef = sessionRef?.toSnapshot() ?? null
    const sequence = ++lane.latestSequence
    transitionAgentRuntime(session, {
      binding: 'persisting',
      conversationTitle: changed ? null : undefined
    })

    const persistence = lane.tail
      .then(async () => {
        if (!isCurrentPersistence(session, providerLaunchGeneration)) return
        const persistedSession =
          (await this.repository.find(session.scope)) ??
          AgentSession.start(session.scope, session.providerId)
        if (!isCurrentPersistence(session, providerLaunchGeneration)) return
        if (sessionRef) persistedSession.bindProviderSession(session.scope, sessionRef)
        else persistedSession.clearProviderSession()
        persistedSession.setExecutionDirectory(executionDirectory)
        await this.repository.save(persistedSession)
        if (isLatestPersistence(session, lane, providerLaunchGeneration, sequence, identity)) {
          session.providerSessionRef = sessionRef?.toSnapshot() ?? null
          transitionAgentRuntime(session, { binding: sessionRef ? 'persisted' : 'unbound' })
        }
      })
      .catch(() => {
        if (isLatestPersistence(session, lane, providerLaunchGeneration, sequence, identity)) {
          // The live directory can be ahead of disk; a repeated report must retry this write.
          lane.latestIdentity = null
          transitionAgentRuntime(session, { binding: 'persistence_failed' })
        }
      })

    lane.tail = persistence
    this.pending.add(persistence)
    void persistence.finally(() => this.pending.delete(persistence))
  }

  recordTitle(
    session: ManagedAgentSession,
    source: ProviderSessionRefSnapshot | 'terminal',
    value: string,
    generation: number
  ): void {
    const title = conversationTitle(value)
    if (!title || !isCurrentPersistence(session, generation)) return
    const lane = this.resolveLane(session, generation)
    const ref = lane.latestSessionRef
    if (!ref) return
    if (source === 'terminal') {
      if (lane.hasProviderTitle) return
    } else {
      if (!sameProviderSession(ref, source)) return
      lane.hasProviderTitle = true
    }
    if (session.runtime.binding.title === title) return
    const expected = this.providers.parseSessionRef(session.providerId, ref)
    transitionAgentRuntime(session, { conversationTitle: title })
    if (!session.shouldPersist || !this.repository.saveConversationTitle) return

    // Serialize behind the binding. A late label must never rebind the Agent,
    // restore a removed Agent, or turn a successful binding into a failed one.
    const update = lane.tail
      .then(async () => {
        if (
          isCurrentPersistence(session, generation) &&
          session.runtime.binding.title === title &&
          sameProviderSession(lane.latestSessionRef, expected)
        ) {
          await this.repository.saveConversationTitle?.(session.scope, expected, title)
        }
      })
      .catch(() => {
        // A missing display label can be recovered on the next report or launch.
      })
    lane.tail = update
    this.pending.add(update)
    void update.finally(() => this.pending.delete(update))
  }

  persistDirectory(session: ManagedAgentSession, directory: string, generation: number): void {
    const lane = this.resolveLane(session, generation)
    this.persist(session, lane.latestSessionRef, generation, directory)
  }

  // A replacement launch only depends on its own previous reports. Shutdown
  // still waits for all sessions, including best-effort title updates.
  async settleSession(session: ManagedAgentSession): Promise<void> {
    await this.lanes.get(session)?.tail
  }

  async waitForIdle(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending])
  }

  async discardProviderSessionRef(session: ManagedAgentSession): Promise<void> {
    this.persist(session, null, session.providerLaunchGeneration)
    await this.settleSession(session)
    if (session.runtime.binding.status === 'persistence_failed') {
      throw createAgentError(
        'AGENT_SESSION_INVALID',
        'Unable to clear the missing Provider conversation reference.'
      )
    }
    session.providerSessionRef = null
    transitionAgentRuntime(session, { binding: 'unbound', conversationTitle: null })
  }

  async clear(session: ManagedAgentSession): Promise<void> {
    await this.settleSession(session)
    if (session.shouldPersist) await this.repository.delete(session.scope)
    this.lanes.delete(session)
    session.providerSessionRef = null
    session.executionDirectory = null
    transitionAgentRuntime(session, {
      binding: 'unbound',
      executionDirectory: null,
      conversationTitle: null
    })
  }

  private resolveLane(
    session: ManagedAgentSession,
    providerLaunchGeneration: number
  ): PersistenceLane {
    const existing = this.lanes.get(session)
    if (existing) {
      if (existing.providerLaunchGeneration !== providerLaunchGeneration) {
        existing.providerLaunchGeneration = providerLaunchGeneration
        existing.hasProviderTitle = false
        existing.latestSessionRef = session.providerSessionRef
        existing.latestIdentity =
          session.runtime.binding.status === 'persistence_failed'
            ? null
            : bindingIdentity(session.providerSessionRef, session.executionDirectory ?? null)
      }
      return existing
    }

    const lane: PersistenceLane = {
      hasProviderTitle: false,
      latestSessionRef: session.providerSessionRef,
      latestIdentity: bindingIdentity(
        session.providerSessionRef,
        session.executionDirectory ?? null
      ),
      latestSequence: 0,
      providerLaunchGeneration,
      tail: Promise.resolve()
    }
    this.lanes.set(session, lane)
    return lane
  }
}

interface PersistenceLane {
  hasProviderTitle: boolean
  latestSessionRef: ProviderSessionRefSnapshot | null
  latestIdentity: string | null
  latestSequence: number
  providerLaunchGeneration: number
  tail: Promise<void>
}

function isCurrentPersistence(
  session: ManagedAgentSession,
  providerLaunchGeneration: number
): boolean {
  return session.providerLaunchGeneration === providerLaunchGeneration
}

function isLatestPersistence(
  session: ManagedAgentSession,
  lane: PersistenceLane,
  providerLaunchGeneration: number,
  sequence: number,
  identity: string | null
): boolean {
  return (
    isCurrentPersistence(session, providerLaunchGeneration) &&
    lane.providerLaunchGeneration === providerLaunchGeneration &&
    lane.latestSequence === sequence &&
    lane.latestIdentity === identity
  )
}

function bindingIdentity(
  sessionRef: ProviderSessionRefSnapshot | null,
  directory: string | null
): string {
  return JSON.stringify([sessionRef?.formatVersion, sessionRef?.kind, sessionRef?.value, directory])
}
