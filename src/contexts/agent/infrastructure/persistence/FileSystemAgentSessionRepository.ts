import { createAgentError } from '../../application/errors/AgentErrors'
import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, stat, unlink } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import type { AgentSessionRepository } from '../../application/ports/AgentSessionRepository'
import type { AgentCreationRepository } from '../../application/ports/AgentCreationRepository'
import {
  toWorkspaceAgentSnapshot,
  type AgentNavigationEntry,
  type AgentNavigationScope
} from '../../application/dto/WorkspaceAgentSnapshot'
import type { AgentNavigationReader } from '../../application/ports/AgentNavigationReader'

import type {
  AgentWorkspaceInitializer,
  InitializeAgentWorkspaceCommand
} from '../../application/ports/AgentWorkspaceInitializer'
import type { AgentProviderRegistryPort } from '../../application/ports/AgentProviderRegistryPort'
import {
  AgentSession,
  type PersistedAgentSessionSnapshot
} from '../../domain/aggregates/AgentSession'
import type { AgentConversationScope } from '../../domain/value-objects/AgentConversationScope'

import { conversationTitle } from '../../domain/value-objects/ConversationTitle'
import {
  sameProviderSession,
  type ProviderSessionRef
} from '../../domain/value-objects/ProviderSessionRef'
import { withWindowsFileLockRetry } from './withWindowsFileLockRetry'

interface AgentWorkspaceSnapshot {
  readonly creations?: readonly {
    readonly operationId: string
    readonly agent: PersistedAgentSessionSnapshot
  }[]
  readonly agents: readonly PersistedAgentSessionSnapshot[]
  readonly projectId: string
  readonly workspaceId: string
}

interface AgentSessionStore {
  readonly version: 7
  readonly workspaces: readonly AgentWorkspaceSnapshot[]
}

export class FileSystemAgentSessionRepository
  implements
    AgentSessionRepository,
    AgentWorkspaceInitializer,
    AgentCreationRepository,
    AgentNavigationReader
{
  private saveQueue = Promise.resolve()
  private currentRead?: { stamp: string; result: Promise<AgentSessionStore> }
  private readonly registeredProviderIds: ReadonlySet<string>

  constructor(
    private readonly filePath: string,
    private readonly providers: AgentProviderRegistryPort
  ) {
    this.registeredProviderIds = new Set(providers.listDescriptors().map(({ id }) => id))
  }

  async find(scope: AgentConversationScope): Promise<AgentSession | null> {
    const { projectId, workspaceId, agentId } = scope.toSnapshot()
    return this.readAgent(projectId, workspaceId, agentId, scope)
  }

  async findAgent(
    projectId: string,
    workspaceId: string,
    agentId: string
  ): Promise<AgentSession | null> {
    return this.readAgent(projectId, workspaceId, agentId)
  }

  private async readAgent(
    projectId: string,
    workspaceId: string,
    agentId: string,
    scope?: AgentConversationScope
  ): Promise<AgentSession | null> {
    const workspace = findWorkspace((await this.readStore()).workspaces, projectId, workspaceId)
    const agent = workspace?.agents.find((candidate) => candidate.agentId === agentId)
    return agent && this.registeredProviderIds.has(agent.providerId)
      ? AgentSession.fromSnapshot(agent, scope)
      : null
  }

  async findWorkspace(
    projectId: string,
    workspaceId: string
  ): Promise<readonly AgentSession[] | null> {
    const store = await this.readStore()
    const workspace = findWorkspace(store.workspaces, projectId, workspaceId)

    return workspace ? this.hydrateRegistered(workspace.agents) : null
  }

  async readNavigation(
    scopes: readonly AgentNavigationScope[]
  ): Promise<readonly AgentNavigationEntry[]> {
    const requested = new Map<string, Set<string>>()
    for (const { projectId, workspaceId } of scopes) {
      const workspaces = requested.get(projectId) ?? new Set<string>()
      workspaces.add(workspaceId)
      requested.set(projectId, workspaces)
    }
    const entries: AgentNavigationEntry[] = []
    for (const { projectId, workspaceId, agents } of (await this.readStore()).workspaces) {
      if (!requested.get(projectId)?.has(workspaceId)) continue
      for (const { agentId, name, providerId, conversationTitle } of agents) {
        if (this.registeredProviderIds.has(providerId)) {
          entries.push({
            projectId,
            workspaceId,
            agentId,
            name,
            providerId,
            ...(conversationTitle ? { conversationTitle } : {})
          })
        }
      }
    }
    return entries
  }

  async findCreation(projectId: string, workspaceId: string, operationId: string) {
    const workspace = findWorkspace((await this.readStore()).workspaces, projectId, workspaceId)
    const record = workspace?.creations?.find((candidate) => candidate.operationId === operationId)
    if (!record || !this.registeredProviderIds.has(record.agent.providerId)) return null
    return toWorkspaceAgentSnapshot(AgentSession.fromSnapshot(this.validateSnapshot(record.agent)))
  }

  async save(session: AgentSession, creationOperationId?: string): Promise<void> {
    const snapshot = this.validateSnapshot(session.toSnapshot())
    await this.update((workspaces) => {
      const existing = findWorkspace(workspaces, snapshot.projectId, snapshot.workspaceId)
      const creations = [...(existing?.creations ?? [])]
      if (creationOperationId) {
        const receipt = creations.find((record) => record.operationId === creationOperationId)
        if (receipt) {
          if (
            receipt.agent.agentId !== snapshot.agentId ||
            receipt.agent.providerId !== snapshot.providerId
          ) {
            throw createAgentError(
              'AGENT_CREATION_CONFLICT',
              'Agent creation receipt conflicts with the requested Agent.'
            )
          }
          return workspaces
        }
        creations.push({
          operationId: creationOperationId,
          agent: {
            ...snapshot,
            providerSessionRef: null,
            conversationTitle: undefined,
            executionDirectory: undefined
          }
        })
      }
      // A rename or move can have read the Agent before its title arrived.
      // Only the dedicated update owns subsequent titles for the same binding.
      const prior = existing?.agents.find((agent) => agent.agentId === snapshot.agentId)
      const next =
        prior?.conversationTitle &&
        prior.providerId === snapshot.providerId &&
        sameProviderSession(prior.providerSessionRef, snapshot.providerSessionRef)
          ? { ...snapshot, conversationTitle: prior.conversationTitle }
          : snapshot
      return replaceWorkspace(workspaces, {
        creations,
        agents: replaceAgentSnapshot(existing?.agents ?? [], next),
        projectId: snapshot.projectId,
        workspaceId: snapshot.workspaceId
      })
    })
  }

  async initializeWorkspace(
    command: InitializeAgentWorkspaceCommand
  ): Promise<readonly AgentSession[]> {
    const initialSnapshots = command.agents.map((agent) => {
      const snapshot = this.validateSnapshot(agent.toSnapshot())
      if (
        snapshot.projectId !== command.projectId ||
        snapshot.workspaceId !== command.workspaceId
      ) {
        throw new Error('Initial Agent does not belong to the target workspace.')
      }
      return snapshot
    })
    let resolvedSnapshots: readonly PersistedAgentSessionSnapshot[] = initialSnapshots

    await this.update((workspaces) => {
      const existing = findWorkspace(workspaces, command.projectId, command.workspaceId)
      if (existing) {
        resolvedSnapshots = existing.agents
        return workspaces
      }

      return replaceWorkspace(workspaces, {
        agents: initialSnapshots,
        projectId: command.projectId,
        workspaceId: command.workspaceId
      })
    })

    return this.hydrateRegistered(resolvedSnapshots)
  }

  async saveConversationTitle(
    scope: AgentConversationScope,
    expected: ProviderSessionRef,
    title: string
  ): Promise<void> {
    const { projectId, workspaceId, agentId } = scope.toSnapshot()
    await this.update((workspaces) => {
      const workspace = findWorkspace(workspaces, projectId, workspaceId)
      const current = workspace?.agents.find((agent) => agent.agentId === agentId)
      if (
        !workspace ||
        !current ||
        current.providerId !== expected.providerId ||
        !sameProviderSession(current.providerSessionRef, expected) ||
        current.conversationTitle === title
      )
        return workspaces
      const agent = AgentSession.fromSnapshot(current)
      agent.setConversationTitle(title)
      return replaceWorkspace(workspaces, {
        ...workspace,
        agents: replaceAgentSnapshot(workspace.agents, agent.toSnapshot())
      })
    })
  }

  async delete(scope: AgentConversationScope): Promise<void> {
    const target = scope.toSnapshot()
    await this.update((workspaces) => {
      const workspace = findWorkspace(workspaces, target.projectId, target.workspaceId)
      if (!workspace) return workspaces
      const agent = workspace.agents.find((candidate) => candidate.agentId === target.agentId)
      if (!agent || !this.registeredProviderIds.has(agent.providerId)) return workspaces

      return replaceWorkspace(workspaces, {
        ...workspace,
        agents: replaceAgentSnapshot(workspace.agents, {
          ...agent,
          providerSessionRef: null,
          conversationTitle: undefined,
          executionDirectory: undefined
        })
      })
    })
  }

  async deleteAgent(projectId: string, workspaceId: string, agentId: string): Promise<void> {
    await this.update((workspaces) => {
      const workspace = findWorkspace(workspaces, projectId, workspaceId)
      if (!workspace) return workspaces

      return replaceWorkspace(workspaces, {
        ...workspace,
        agents: workspace.agents.filter((candidate) => candidate.agentId !== agentId)
      })
    })
  }

  async deleteProject(projectId: string): Promise<void> {
    await this.update((workspaces) =>
      workspaces.filter((candidate) => candidate.projectId !== projectId)
    )
  }

  private async update(
    updateWorkspaces: (
      workspaces: readonly AgentWorkspaceSnapshot[]
    ) => readonly AgentWorkspaceSnapshot[]
  ): Promise<void> {
    const update = this.saveQueue
      .catch(() => undefined)
      .then(async () => {
        // Mutations always start from disk and never edit a shared read snapshot.
        const store = await this.loadStore()
        const workspaces = updateWorkspaces(store.workspaces)
        if (workspaces === store.workspaces) return
        await this.writeStore({ version: 7, workspaces })
        this.currentRead = undefined
      })

    this.saveQueue = update
    await update
  }

  // The sidebar, workspace restore and individual attaches can all need the
  // same file. Share only the latest validated snapshot and hydrate fresh Agents.
  private async readStore(): Promise<AgentSessionStore> {
    let file
    try {
      file = await withWindowsFileLockRetry(() => stat(this.filePath, { bigint: true }))
    } catch (error) {
      this.currentRead = undefined
      if (isMissingFileError(error)) return { version: 7, workspaces: [] }
      throw error
    }
    const stamp = [file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs].join(':')
    if (this.currentRead?.stamp === stamp) return this.currentRead.result
    const result = this.loadStore()
    this.currentRead = { stamp, result }
    try {
      return await result
    } catch (error) {
      if (this.currentRead?.result === result) this.currentRead = undefined
      throw error
    }
  }

  private async loadStore(): Promise<AgentSessionStore> {
    try {
      const contents = await withWindowsFileLockRetry(() => readFile(this.filePath, 'utf8'))
      const parsed = JSON.parse(contents) as Partial<
        Omit<AgentSessionStore, 'version'> & { readonly version: 5 | 6 | 7 }
      >

      if (
        (parsed.version !== 5 && parsed.version !== 6 && parsed.version !== 7) ||
        !Array.isArray(parsed.workspaces)
      ) {
        throw new Error('Persisted Agent session store is invalid.')
      }

      return this.validateStore({
        version: 7,
        workspaces: parsed.workspaces as readonly AgentWorkspaceSnapshot[]
      })
    } catch (error) {
      if (isMissingFileError(error)) {
        return { version: 7, workspaces: [] }
      }

      throw error
    }
  }

  private writeStore(store: AgentSessionStore): Promise<void> {
    return writeFileAtomically(this.filePath, `${JSON.stringify(store, null, 2)}\n`)
  }

  private hydrateRegistered(snapshots: readonly PersistedAgentSessionSnapshot[]): AgentSession[] {
    return snapshots
      .filter(({ providerId }) => this.registeredProviderIds.has(providerId))
      .map((snapshot) => AgentSession.fromSnapshot(snapshot))
  }

  private validateStore(store: AgentSessionStore): AgentSessionStore {
    return {
      version: 7,
      workspaces: store.workspaces.map((workspace) => ({
        ...workspace,
        creations: validateCreationRecords(workspace.creations ?? []),
        // Unregistered Providers have no codec. Keep their original data for later writes.
        agents: workspace.agents.map((agent) =>
          agent.providerId?.trim() && !this.registeredProviderIds.has(agent.providerId)
            ? agent
            : this.validateSnapshot(agent)
        )
      }))
    }
  }

  private validateSnapshot(snapshot: PersistedAgentSessionSnapshot): PersistedAgentSessionSnapshot {
    this.providers.require(snapshot.providerId)
    return {
      ...snapshot,
      conversationTitle: snapshot.providerSessionRef
        ? conversationTitle(snapshot.conversationTitle)
        : undefined,
      providerSessionRef: snapshot.providerSessionRef
        ? this.providers
            .parseSessionRef(snapshot.providerId, snapshot.providerSessionRef)
            .toSnapshot()
        : null
    }
  }
}

function findWorkspace(
  workspaces: readonly AgentWorkspaceSnapshot[],
  projectId: string,
  workspaceId: string
): AgentWorkspaceSnapshot | undefined {
  return workspaces.find(
    (candidate) => candidate.projectId === projectId && candidate.workspaceId === workspaceId
  )
}

function validateCreationRecords(records: NonNullable<AgentWorkspaceSnapshot['creations']>) {
  if (
    !Array.isArray(records) ||
    records.some((record) => !record.operationId?.trim() || !record.agent?.agentId?.trim()) ||
    new Set(records.map((record) => record.operationId)).size !== records.length
  ) {
    throw new Error('Persisted Agent creation records are invalid.')
  }
  return records
}

function replaceWorkspace(
  workspaces: readonly AgentWorkspaceSnapshot[],
  workspace: AgentWorkspaceSnapshot
): readonly AgentWorkspaceSnapshot[] {
  return [
    ...workspaces.filter(
      (candidate) =>
        candidate.projectId !== workspace.projectId ||
        candidate.workspaceId !== workspace.workspaceId
    ),
    workspace
  ]
}

function replaceAgentSnapshot(
  agents: readonly PersistedAgentSessionSnapshot[],
  snapshot: PersistedAgentSessionSnapshot
): readonly PersistedAgentSessionSnapshot[] {
  const existing = agents.find((candidate) => candidate.agentId === snapshot.agentId)
  if (!existing) return [...agents, snapshot]
  if (existing.providerId !== snapshot.providerId) {
    throw createAgentError('AGENT_CREATION_CONFLICT', 'Agent identity belongs to another Provider.')
  }
  return agents.map((candidate) => (candidate.agentId === snapshot.agentId ? snapshot : candidate))
}

async function writeFileAtomically(filePath: string, contents: string): Promise<void> {
  const directory = dirname(filePath)
  const temporaryPath = join(directory, `.${basename(filePath)}.tmp-${process.pid}-${randomUUID()}`)
  let temporaryFile: FileHandle | null = null

  await mkdir(directory, { recursive: true })

  try {
    temporaryFile = await open(temporaryPath, 'wx')
    await temporaryFile.writeFile(contents)
    await temporaryFile.sync()
    await temporaryFile.close()
    temporaryFile = null
    await withWindowsFileLockRetry(() => rename(temporaryPath, filePath))
  } catch (error) {
    await temporaryFile?.close().catch(() => undefined)
    await unlink(temporaryPath).catch(() => undefined)
    throw error
  }
}

function isMissingFileError(error: unknown): boolean {
  return (
    error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT'
  )
}
