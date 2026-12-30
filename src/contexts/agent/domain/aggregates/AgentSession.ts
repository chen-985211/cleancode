import { createAgentDomainError } from '../errors/AgentDomainError'
import type { AgentConversationScope } from '../value-objects/AgentConversationScope'
import { conversationTitle } from '../value-objects/ConversationTitle'
import {
  sameProviderSession,
  ProviderSessionRef,
  type ProviderSessionRefSnapshot
} from '../value-objects/ProviderSessionRef'

export interface AgentLayoutSnapshot {
  readonly position: { readonly x: number; readonly y: number }
  readonly size: { readonly height: number; readonly width: number }
}

export const defaultAgentLayoutPosition = { x: 540, y: 120 } as const
export const defaultAgentLayoutSize = { width: 720, height: 460 } as const

export interface PersistedAgentSessionSnapshot {
  readonly agentId: string
  readonly conversationTitle?: string
  readonly executionDirectory?: string
  readonly cleancodeMcpEnabled: boolean
  readonly layout: AgentLayoutSnapshot
  readonly name: string
  readonly projectId: string
  readonly providerId: string
  readonly providerSessionRef: ProviderSessionRefSnapshot | null
  readonly workspaceId: string
}

export interface CreateAgentSessionInput {
  readonly agentId: string
  readonly cleancodeMcpEnabled?: boolean
  readonly layout: AgentLayoutSnapshot
  readonly name: string
  readonly projectId: string
  readonly providerId: string
  readonly workspaceId: string
}

export class AgentSession {
  private constructor(
    readonly id: string,
    readonly projectId: string,
    readonly workspaceId: string,
    readonly providerId: string,
    private agentName: string,
    private agentLayout: AgentLayoutSnapshot,
    private isCleancodeMcpEnabled: boolean,
    private providerSession: ProviderSessionRef | null,
    private activeScope: AgentConversationScope | null = null,
    private directory: string | null = null,
    private title?: string
  ) {}

  static create(input: CreateAgentSessionInput): AgentSession {
    return new AgentSession(
      requireValue(input.agentId, 'agentId'),
      requireValue(input.projectId, 'projectId'),
      requireValue(input.workspaceId, 'workspaceId'),
      requireValue(input.providerId, 'providerId'),
      normalizeName(input.name),
      normalizeLayout(input.layout),
      input.cleancodeMcpEnabled ?? true,
      null
    )
  }

  static start(scope: AgentConversationScope, providerId: string): AgentSession {
    const snapshot = scope.toSnapshot()
    const session = AgentSession.create({
      agentId: snapshot.agentId,
      layout: {
        position: defaultAgentLayoutPosition,
        size: defaultAgentLayoutSize
      },
      name: 'Agent 1',
      projectId: snapshot.projectId,
      providerId,
      workspaceId: snapshot.workspaceId
    })
    session.activeScope = scope
    return session
  }

  static fromSnapshot(
    snapshot: PersistedAgentSessionSnapshot,
    activeScope: AgentConversationScope | null = null
  ): AgentSession {
    return new AgentSession(
      requireValue(snapshot.agentId, 'agentId'),
      requireValue(snapshot.projectId, 'projectId'),
      requireValue(snapshot.workspaceId, 'workspaceId'),
      requireValue(snapshot.providerId, 'providerId'),
      normalizeName(snapshot.name),
      normalizeLayout(snapshot.layout),
      snapshot.cleancodeMcpEnabled,
      snapshot.providerSessionRef
        ? ProviderSessionRef.create(snapshot.providerSessionRef, snapshot.providerId)
        : null,
      activeScope,
      normalizeExecutionDirectory(snapshot.executionDirectory),
      snapshot.providerSessionRef ? conversationTitle(snapshot.conversationTitle) : undefined
    )
  }

  bindProviderSession(sessionRef: ProviderSessionRef): void
  bindProviderSession(scope: AgentConversationScope, sessionRef: ProviderSessionRef): void
  bindProviderSession(
    scopeOrSessionRef: AgentConversationScope | ProviderSessionRef,
    explicitSessionRef?: ProviderSessionRef
  ): void {
    const scope = explicitSessionRef
      ? (scopeOrSessionRef as AgentConversationScope)
      : this.activeScope
    const sessionRef = explicitSessionRef ?? (scopeOrSessionRef as ProviderSessionRef)

    if (!scope) {
      throw createAgentDomainError(
        'AGENT_SESSION_INVALID',
        'An Agent conversation scope is required before binding a Provider session.'
      )
    }

    this.assertOwnsScope(scope)
    const next = sessionRef.forProvider(this.providerId)
    if (!sameProviderSession(this.providerSession, next)) this.title = undefined
    this.providerSession = next
  }

  get conversationTitle(): string | undefined {
    return this.title
  }

  setConversationTitle(value: string): void {
    if (this.providerSession) this.title = conversationTitle(value) ?? this.title
  }

  get boundProviderSessionRef(): ProviderSessionRef | null {
    return this.activeScope ? this.providerSession : null
  }

  get providerSessionRef(): ProviderSessionRef | null {
    return this.providerSession
  }

  get name(): string {
    return this.agentName
  }

  get layout(): AgentLayoutSnapshot {
    return copyLayout(this.agentLayout)
  }

  get cleancodeMcpEnabled(): boolean {
    return this.isCleancodeMcpEnabled
  }

  rename(name: string): void {
    this.agentName = normalizeName(name)
  }

  updateLayout(layout: AgentLayoutSnapshot): void {
    this.agentLayout = normalizeLayout(layout)
  }

  setCleancodeMcpEnabled(enabled: boolean): void {
    this.isCleancodeMcpEnabled = enabled
  }

  get executionDirectory(): string | null {
    return this.directory
  }

  setExecutionDirectory(directory: string | null): void {
    this.directory = normalizeExecutionDirectory(directory)
  }

  clearProviderSession(): void {
    this.providerSession = null
    this.title = undefined
    this.directory = null
  }

  toSnapshot(): PersistedAgentSessionSnapshot {
    return {
      agentId: this.id,
      ...(this.title ? { conversationTitle: this.title } : {}),
      ...(this.directory ? { executionDirectory: this.directory } : {}),
      cleancodeMcpEnabled: this.isCleancodeMcpEnabled,
      layout: copyLayout(this.agentLayout),
      name: this.agentName,
      projectId: this.projectId,
      providerId: this.providerId,
      providerSessionRef: this.providerSession?.toSnapshot() ?? null,
      workspaceId: this.workspaceId
    }
  }

  private assertOwnsScope(scope: AgentConversationScope): void {
    const snapshot = scope.toSnapshot()

    if (
      snapshot.agentId !== this.id ||
      snapshot.projectId !== this.projectId ||
      snapshot.workspaceId !== this.workspaceId
    ) {
      throw createAgentDomainError(
        'AGENT_SESSION_INVALID',
        'Agent conversation scope does not belong to this Agent.'
      )
    }
  }
}

function requireValue(value: string, fieldName: string): string {
  const normalized = value.trim()

  if (!normalized) {
    throw createAgentDomainError('AGENT_SESSION_INVALID', `Agent ${fieldName} cannot be empty.`, {
      fieldName
    })
  }

  return normalized
}

function normalizeName(name: string): string {
  return requireValue(name, 'name')
}

function normalizeLayout(layout: AgentLayoutSnapshot): AgentLayoutSnapshot {
  const values = [layout.position.x, layout.position.y, layout.size.width, layout.size.height]

  if (!values.every(Number.isFinite) || layout.size.width <= 0 || layout.size.height <= 0) {
    throw createAgentDomainError('AGENT_SESSION_INVALID', 'Agent layout is invalid.')
  }

  return copyLayout(layout)
}

function copyLayout(layout: AgentLayoutSnapshot): AgentLayoutSnapshot {
  return {
    position: { ...layout.position },
    size: { ...layout.size }
  }
}

function normalizeExecutionDirectory(directory: string | null | undefined): string | null {
  if (directory == null) return null
  if (
    typeof directory !== 'string' ||
    directory.includes('\0') ||
    !/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(directory)
  ) {
    throw createAgentDomainError(
      'AGENT_SESSION_INVALID',
      'Agent execution directory must be absolute.'
    )
  }
  return directory
}
