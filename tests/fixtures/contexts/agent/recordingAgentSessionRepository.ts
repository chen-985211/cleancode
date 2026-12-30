import type { AgentSessionRepository } from '../../../../src/contexts/agent/application/ports/AgentSessionRepository'
import { AgentSession } from '../../../../src/contexts/agent/domain/aggregates/AgentSession'
import type { AgentConversationScope } from '../../../../src/contexts/agent/domain/value-objects/AgentConversationScope'
import {
  sameProviderSession,
  type ProviderSessionRef
} from '../../../../src/contexts/agent/domain/value-objects/ProviderSessionRef'

export class RecordingAgentSessionRepository implements AgentSessionRepository {
  readonly sessions = new Map<string, AgentSession>()

  async find(scope: AgentConversationScope): Promise<AgentSession | null> {
    const snapshot = scope.toSnapshot()
    const session = this.sessions.get(
      agentKey(snapshot.projectId, snapshot.workspaceId, snapshot.agentId)
    )
    return session ? AgentSession.fromSnapshot(session.toSnapshot(), scope) : null
  }

  findAgent(projectId: string, workspaceId: string, agentId: string): Promise<AgentSession | null> {
    return Promise.resolve(this.sessions.get(agentKey(projectId, workspaceId, agentId)) ?? null)
  }

  findWorkspace(projectId: string, workspaceId: string): Promise<readonly AgentSession[]> {
    return Promise.resolve(
      [...this.sessions.values()].filter(
        (session) => session.projectId === projectId && session.workspaceId === workspaceId
      )
    )
  }

  save(session: AgentSession): Promise<void> {
    this.sessions.set(
      agentKey(session.projectId, session.workspaceId, session.id),
      AgentSession.fromSnapshot(session.toSnapshot())
    )
    return Promise.resolve()
  }

  async saveConversationTitle(
    scope: AgentConversationScope,
    expected: ProviderSessionRef,
    title: string
  ) {
    const current = await this.find(scope)
    if (current && sameProviderSession(current.providerSessionRef, expected)) {
      current.setConversationTitle(title)
      await this.save(current)
    }
  }

  delete(scope: AgentConversationScope): Promise<void> {
    const snapshot = scope.toSnapshot()
    this.sessions.delete(agentKey(snapshot.projectId, snapshot.workspaceId, snapshot.agentId))
    return Promise.resolve()
  }

  deleteAgent(projectId: string, workspaceId: string, agentId: string): Promise<void> {
    this.sessions.delete(agentKey(projectId, workspaceId, agentId))
    return Promise.resolve()
  }

  deleteProject(projectId: string): Promise<void> {
    for (const [key, session] of this.sessions) {
      if (session.projectId === projectId) this.sessions.delete(key)
    }
    return Promise.resolve()
  }
}

function agentKey(projectId: string, workspaceId: string, agentId: string): string {
  return JSON.stringify([projectId, workspaceId, agentId])
}
