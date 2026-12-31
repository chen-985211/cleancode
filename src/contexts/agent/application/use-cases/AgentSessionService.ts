import { createAgentError } from '../errors/AgentErrors'
import * as McpAccess from './AgentSessionMcpAccess'
import { needsAgentMcpReconnect, recoverAgentMcpLaunch } from './AgentSessionMcpRecovery'
import type { UpdateWorkspaceAgentMcpCapabilityCommand } from '../ports/WorkspaceAgentRuntimePort'
import type { AgentToolCategories } from '../../domain/value-objects/AgentToolCategories'
import { agentMcpDenial } from '../dto/AgentMcpConfiguration'
import type {
  AgentSessionInput,
  AgentSessionSnapshot,
  AgentToolApprovalDecisionResult,
  AgentToolApprovalRequest
} from '../dto/AgentSessionProtocol'
import { createUnrestorableAgentSessionSnapshot } from '../dto/createUnrestorableAgentSessionSnapshot'
import type { AgentMcpServerPort, AgentMcpToolCallCommand } from '../ports/AgentMcpServerPort'
import type { AgentSessionRepository } from '../ports/AgentSessionRepository'
import {
  allowAgentRuntimeScope,
  type AgentRuntimeScopeValidationPort
} from '../ports/AgentRuntimeScopeValidationPort'
import type { AgentTerminalRuntimePort } from '../ports/AgentTerminalRuntimePort'
import type { AgentProviderRegistryPort } from '../ports/AgentProviderRegistryPort'
import {
  defaultAgentProviderPreferencesRepository,
  type AgentProviderPreferencesRepository
} from '../ports/AgentProviderPreferencesRepository'
import type { AgentSession } from '../../domain/aggregates/AgentSession'
import type { AgentToolExecutionResult } from './ExecuteAgentToolUseCase'

import { AgentProviderAvailabilityService } from '../services/AgentProviderAvailabilityService'
import {
  AgentToolApprovalCoordinator,
  type AgentToolExecutionOperations
} from './AgentToolApprovalCoordinator'
import { AgentApplicationShutdownCoordinator } from './AgentApplicationShutdownCoordinator'
import { AgentProviderLaunchShutdownCoordinator } from './AgentProviderLaunchShutdownCoordinator'
import { AgentProviderLaunchCoordinator } from './AgentProviderLaunchCoordinator'
import { AgentActivityRegistry } from '../services/AgentActivityRegistry'
import { ManagedAgentActivityRegistry } from './ManagedAgentActivityRegistry'
import * as Interaction from './AgentSessionInteractionCoordinator'
import { AgentProviderSessionPersistenceCoordinator } from './AgentProviderSessionPersistenceCoordinator'
import { disposeOtherAgentSessionScopes } from './AgentSessionCollection'
import { AgentToolInvocationCoordinator } from './AgentToolInvocationCoordinator'
import {
  AgentSessionRuntimeCoordinator,
  createAgentSessionRuntimeOwner,
  isOwnedAgentSession,
  type AgentRuntimeAttachmentLease,
  type AgentRuntimeSuspensionLease,
  type AgentSessionRuntimeOwner
} from './AgentSessionRuntimeCoordinator'
import {
  beginAgentTerminalRuntime,
  createAgentSessionCallbacks,
  createAgentConversationScope,
  createInitialAgentRuntime,
  createAgentRuntimeSessionId,
  disposeAllAgentSessionRuntimeResources,
  disposeAgentLaunchArtifacts,
  findOwnedManagedAgentSession,
  recordAgentSessionStartFailure,
  recordAgentSessionStopFailure,
  recordAgentTerminalExit,
  recordAgentTerminalRunning,
  recordAgentTerminalStartFailure,
  recordAgentTerminalStopped,
  requireManagedAgentSession,
  toAgentSessionSnapshot,
  unregisterAgentMcpEndpoint,
  validateAgentRuntimeScope,
  validateManagedAgentRuntimeScope,
  type AttachAgentSessionCommand,
  type ManagedAgentSession
} from './AgentSessionRuntimeState'

import { AgentExecutionDirectoryCoordinator } from '../services/AgentExecutionDirectoryCoordinator'
import { AgentMessageMailbox } from '../services/AgentMessageMailbox'
import {
  homeAgentExecutionDirectory,
  type AgentExecutionDirectoryPort
} from '../ports/AgentExecutionDirectoryPort'

export class AgentSessionService {
  private readonly executionDirectories: AgentExecutionDirectoryCoordinator
  private readonly sessions = new Map<string, ManagedAgentSession>()
  private readonly approvalCoordinator: AgentToolApprovalCoordinator
  private readonly applicationShutdown: AgentApplicationShutdownCoordinator
  private readonly persistence: AgentProviderSessionPersistenceCoordinator
  private readonly providerLaunch: AgentProviderLaunchCoordinator
  private readonly providerLaunchShutdown: AgentProviderLaunchShutdownCoordinator
  private readonly managedActivity: ManagedAgentActivityRegistry
  private readonly interactions: Interaction.Coordinator
  private readonly toolInvocations: AgentToolInvocationCoordinator
  private readonly runtimeCoordinator = new AgentSessionRuntimeCoordinator()
  private latestMcpCategories?: AgentToolCategories
  private isApplicationShuttingDown = false

  constructor(
    private readonly terminalRuntime: AgentTerminalRuntimePort,
    private readonly mcpServerPort: AgentMcpServerPort,
    toolExecution: AgentToolExecutionOperations,
    private readonly sessionRepository: AgentSessionRepository,
    private readonly providers: AgentProviderRegistryPort,
    private readonly defaultProviderId: string,
    private readonly scopeValidation: AgentRuntimeScopeValidationPort = allowAgentRuntimeScope,
    private readonly providerAvailability = new AgentProviderAvailabilityService(providers),
    private readonly providerPreferences: AgentProviderPreferencesRepository = defaultAgentProviderPreferencesRepository,
    activityRegistry: AgentActivityRegistry = new AgentActivityRegistry(),
    mailbox = new AgentMessageMailbox(),
    executionDirectories: AgentExecutionDirectoryPort = homeAgentExecutionDirectory
  ) {
    this.executionDirectories = new AgentExecutionDirectoryCoordinator(executionDirectories)
    this.managedActivity = new ManagedAgentActivityRegistry(activityRegistry)
    this.interactions = new Interaction.Coordinator(
      terminalRuntime,
      this.managedActivity,
      (sessionId) => this.findSessionById(sessionId)
    )
    this.toolInvocations = new AgentToolInvocationCoordinator({
      execute: (command) => {
        command.permission?.throwIfAborted()
        return toolExecution.execute(command)
      },
      cancel: (command, reason) => toolExecution.cancel(command, reason)
    })
    this.approvalCoordinator = new AgentToolApprovalCoordinator(this.toolInvocations, (sessionId) =>
      this.findSessionById(sessionId)
    )
    this.persistence = new AgentProviderSessionPersistenceCoordinator(sessionRepository, providers)
    this.providerLaunchShutdown = new AgentProviderLaunchShutdownCoordinator(terminalRuntime)
    this.providerLaunch = new AgentProviderLaunchCoordinator(
      terminalRuntime,
      providers,
      scopeValidation,
      providerAvailability,
      providerPreferences,
      this.managedActivity,
      this.persistence,
      this.providerLaunchShutdown,
      mailbox,
      (session) => this.beginSessionToolClosing(session),
      (session) => this.settleSessionToolCalls(session),
      this.executionDirectories
    )
    this.applicationShutdown = new AgentApplicationShutdownCoordinator({
      beginClosing: (session) => this.beginSessionToolClosing(session),
      clearRuntime: () => this.runtimeCoordinator.clear(),
      clearSessions: () => this.sessions.clear(),
      disposeMcpServer: () => this.mcpServerPort.dispose(),
      forgetSession: (sessionId) => this.toolInvocations.forgetSession(sessionId),
      listSessions: () => [...this.sessions.values()],
      releaseTerminalReferences: () => {
        this.managedActivity.releaseAll()
        this.terminalRuntime.releaseApplicationShutdown()
      },
      requestProviderShutdown: (session) => this.providerLaunchShutdown.request(session),
      settleTools: (session) => this.settleSessionToolCalls(session),
      stopAdmission: () => {
        this.isApplicationShuttingDown = true
        this.runtimeCoordinator.stop()
      },
      waitForAdmissionIdle: () => this.runtimeCoordinator.waitForIdle(),
      waitForPersistence: () => this.persistence.waitForIdle()
    })
  }

  async attach(command: AttachAgentSessionCommand): Promise<AgentSessionSnapshot> {
    const owner = createAgentSessionRuntimeOwner({
      ...command,
      projectId: command.projectId ?? command.projectDirectory
    })
    return this.runtimeCoordinator.runAttach(owner, () => this.attachUnserialized(command))
  }

  private async attachUnserialized(
    command: AttachAgentSessionCommand
  ): Promise<AgentSessionSnapshot> {
    const scope = createAgentConversationScope(command)
    const scopeSnapshot = await validateAgentRuntimeScope(command, scope, this.scopeValidation)
    const sessionKey = scope.key
    const existingSession = this.sessions.get(sessionKey)
    if (existingSession && command.agentName) {
      this.interactions.updateAgentName(existingSession, command.agentName)
    }
    if (
      existingSession &&
      existingSession.isTerminalRunning &&
      (command.restartMode === undefined ||
        existingSession.runtime.launch.status === 'launching' ||
        existingSession.runtime.launch.status === 'running')
    ) {
      existingSession.callbacks = createAgentSessionCallbacks(command)
      this.approvalCoordinator.replayWaiting(existingSession)
      if (command.columns && command.rows) {
        this.terminalRuntime.resize(existingSession.sessionId, command.columns, command.rows)
      }
      return toAgentSessionSnapshot(existingSession)
    }
    if (existingSession?.isTerminalRunning) {
      existingSession.initialPrompt ??= command.initialPrompt
      existingSession.callbacks = createAgentSessionCallbacks(command)
      if (command.restartMode === 'new') {
        await disposeAgentLaunchArtifacts(existingSession)
        await this.persistence.clear(existingSession)
      }
      existingSession.isStopping = false
      this.toolInvocations.reopenSession(existingSession.sessionId)
      try {
        await this.registerMcpEndpoint(existingSession)
        await this.providerLaunch.launch(existingSession)
      } catch {
        recordAgentSessionStartFailure(existingSession)
        this.beginSessionToolClosing(existingSession)
      }
      return toAgentSessionSnapshot(existingSession)
    }
    if (existingSession) {
      await this.disposeManagedSession(sessionKey, existingSession)
    }
    await disposeOtherAgentSessionScopes(
      this.sessions,
      command.workspaceDirectory,
      command.agentId,
      sessionKey,
      (key, session) => this.disposeManagedSession(key, session)
    )
    const shouldPersist = command.persistenceMode !== 'ephemeral'
    if (command.restartMode === 'new' && shouldPersist) {
      await this.sessionRepository.delete(scope)
    }
    let persistedSession: AgentSession | null = null
    let workspaceAgent: AgentSession | null = null
    try {
      persistedSession = shouldPersist ? await this.sessionRepository.find(scope) : null
      workspaceAgent =
        persistedSession ??
        (await this.sessionRepository.findAgent(
          scope.toSnapshot().projectId,
          command.workspaceId,
          command.agentId
        ))
    } catch {
      return createUnrestorableAgentSessionSnapshot({
        agentId: command.agentId,
        gitBranch: command.gitBranch ?? null,
        projectDirectory: command.projectDirectory,
        projectId: scopeSnapshot.projectId,
        sessionId: createAgentRuntimeSessionId(),
        terminalSourceTheme: command.terminalSourceTheme,
        providerId: command.providerId ?? this.defaultProviderId,
        workspaceDirectory: command.workspaceDirectory,
        workspaceId: command.workspaceId
      })
    }
    if (workspaceAgent && command.providerId && workspaceAgent.providerId !== command.providerId) {
      throw createAgentError(
        'AGENT_PROVIDER_MISMATCH',
        'The Agent Provider cannot be changed after the Agent is created.',
        {
          agentId: command.agentId,
          expectedProviderId: workspaceAgent.providerId,
          providerId: command.providerId
        }
      )
    }
    const providerId = workspaceAgent?.providerId ?? command.providerId ?? this.defaultProviderId
    const mcpSupported = this.providers.require(providerId).descriptor.capabilities.cleancodeMcp
    const providerSessionRef = persistedSession?.boundProviderSessionRef?.toSnapshot() ?? null
    const cleancodeMcpEnabled = workspaceAgent?.cleancodeMcpEnabled ?? mcpSupported
    const session: ManagedAgentSession = {
      initialPrompt: command.initialPrompt,
      agentId: command.agentId,
      agentName: command.agentName ?? workspaceAgent?.name,
      callbacks: createAgentSessionCallbacks(command),
      cleancodeMcpEnabled,
      columns: command.columns ?? 88,
      gitBranch: command.gitBranch ?? null,
      isTerminalRunning: false,
      isStopping: false,
      launchArtifacts: null,
      mcpSupported,
      shouldPersist,
      projectDirectory: command.projectDirectory,
      projectId: scope.toSnapshot().projectId,
      providerId,
      providerLaunchGeneration: 0,
      providerSessionRef,
      executionDirectory: persistedSession?.executionDirectory ?? null,
      rows: command.rows ?? 24,
      runtime: createInitialAgentRuntime({
        executionDirectory: persistedSession?.executionDirectory,
        conversationTitle: persistedSession?.conversationTitle,
        binding: providerSessionRef ? 'persisted' : 'unbound',
        mcp: !cleancodeMcpEnabled ? 'disabled' : !mcpSupported ? 'unsupported' : 'inactive'
      }),
      scope,
      sessionId: createAgentRuntimeSessionId(),
      terminalSourceTheme: command.terminalSourceTheme,
      workspaceDirectory: command.workspaceDirectory,
      workspaceId: command.workspaceId
    }
    this.sessions.set(sessionKey, session)
    try {
      await this.registerMcpEndpoint(session)
      await this.startManagedProcess(session)
    } catch {
      recordAgentSessionStartFailure(session)
      this.toolInvocations.beginSessionClosing(session.sessionId)
    }
    return toAgentSessionSnapshot(session)
  }
  readonly write = (command: AgentSessionInput): void => this.interactions.write(command)
  readonly resize = (command: Interaction.ResizeCommand): void => this.interactions.resize(command)
  readonly updateMetadata = (command: Interaction.MetadataCommand): boolean =>
    this.interactions.updateMetadata(command)
  async suspendWorkspaceDirectory(
    workspaceDirectory: string
  ): Promise<AgentRuntimeSuspensionLease> {
    const ownsDirectory = (owner: Pick<AgentSessionRuntimeOwner, 'workspaceDirectory'>): boolean =>
      owner.workspaceDirectory === workspaceDirectory
    const attachmentLease = await this.runtimeCoordinator.acquireDirectoryLease(
      workspaceDirectory,
      ownsDirectory
    )
    let releaseDirectory: (() => void) | undefined
    try {
      releaseDirectory = await this.executionDirectories.block(
        workspaceDirectory,
        this.sessions.values(),
        ownsDirectory
      )
      const results = await this.runtimeCoordinator.runForOwners(ownsDirectory, (owner) =>
        this.suspendRuntimeOwner(owner)
      )
      return {
        ...attachmentLease,
        release: () => {
          releaseDirectory?.()
          attachmentLease.release()
        },
        resolve: () => {
          releaseDirectory?.()
          attachmentLease.resolve()
        },
        quarantine: () => {
          releaseDirectory?.()
          attachmentLease.quarantine()
        },
        resume: () => this.resumeWorkspaceDirectory(workspaceDirectory),
        wasSuspended: results.some(Boolean)
      }
    } catch (error) {
      releaseDirectory?.()
      attachmentLease.release()
      throw error
    }
  }
  async resumeWorkspaceDirectory(workspaceDirectory: string): Promise<void> {
    await this.runtimeCoordinator.runForOwners(
      (owner) => owner.workspaceDirectory === workspaceDirectory,
      (owner) => this.resumeRuntimeOwner(owner)
    )
  }
  isWorkspaceQuarantined(projectDirectory: string, workspaceId: string): boolean {
    return this.runtimeCoordinator.isWorkspaceQuarantined(projectDirectory, workspaceId)
  }
  resolveProjectQuarantines(projectDirectory: string): void {
    this.runtimeCoordinator.resolveProjectQuarantines(projectDirectory)
  }

  async executeMcpTool(command: AgentMcpToolCallCommand): Promise<AgentToolExecutionResult> {
    if (this.isApplicationShuttingDown) {
      throw createAgentError('AGENT_SESSION_NOT_FOUND', 'Agent session service is shutting down.')
    }
    const session = requireManagedAgentSession(this.sessions.values(), command.sessionId)
    const permission = McpAccess.admitAgentMcpTool(session, command.toolName)
    return this.toolInvocations.runSessionToolCall(session.sessionId, () =>
      this.approvalCoordinator.execute(session, command, permission)
    )
  }

  approveTool(command: { readonly approvalId: string }): Promise<AgentToolApprovalDecisionResult> {
    return this.approvalCoordinator.approve(command.approvalId)
  }

  rejectTool(command: { readonly approvalId: string }): Promise<void> {
    return this.approvalCoordinator.reject(command.approvalId)
  }

  listPendingApprovals(): readonly AgentToolApprovalRequest[] {
    return this.approvalCoordinator.list()
  }

  replayToolApprovals(command: {
    readonly projectDirectory: string
    readonly workspaceId: string
  }): void {
    this.approvalCoordinator.replayWaiting(command)
  }

  async disposeSession(command: {
    readonly projectDirectory: string
    readonly workspaceId: string
  }): Promise<AgentRuntimeAttachmentLease> {
    const matches = (owner: AgentSessionRuntimeOwner): boolean =>
      owner.projectDirectory === command.projectDirectory &&
      owner.workspaceId === command.workspaceId
    return this.runtimeCoordinator.runWithWorkspaceLease(
      command.projectDirectory,
      command.workspaceId,
      matches,
      (owner) => this.disposeRuntimeOwner(owner)
    )
  }

  async disposeAgent(command: {
    readonly agentId: string
    readonly projectId: string
    readonly workspaceId: string
  }): Promise<AgentRuntimeAttachmentLease> {
    const matches = (owner: AgentSessionRuntimeOwner): boolean =>
      owner.agentId === command.agentId &&
      owner.projectId === command.projectId &&
      owner.workspaceId === command.workspaceId
    return this.runtimeCoordinator.runWithAgentLease(
      command.projectId,
      command.workspaceId,
      command.agentId,
      matches,
      (owner) => this.disposeRuntimeOwner(owner)
    )
  }

  async reconfigureAgent(
    command: UpdateWorkspaceAgentMcpCapabilityCommand
  ): Promise<AgentSessionSnapshot | null> {
    const results = await this.runtimeCoordinator.runStartForOwners(
      (owner) =>
        owner.agentId === command.agentId &&
        owner.projectId === command.projectId &&
        owner.workspaceId === command.workspaceId,
      (owner) => this.reconfigureRuntimeOwner(owner, command)
    )
    return results.find((result) => result !== null) ?? null
  }

  async disposeProject(projectDirectory: string): Promise<AgentRuntimeAttachmentLease> {
    const matches = (owner: AgentSessionRuntimeOwner): boolean =>
      owner.projectDirectory === projectDirectory
    return this.runtimeCoordinator.runWithProjectLease(projectDirectory, matches, (owner) =>
      this.disposeRuntimeOwner(owner)
    )
  }

  async disposeAll(): Promise<void> {
    this.runtimeCoordinator.stop()
    await this.runtimeCoordinator.waitForIdle()
    const sessions = [...this.sessions.values()]
    await disposeAllAgentSessionRuntimeResources({
      beginClosing: (session) => this.beginSessionToolClosing(session),
      disposeMcpServer: () => this.mcpServerPort.dispose(),
      disposeTerminalRuntime: () => this.terminalRuntime.disposeAll(),
      requestProviderShutdown: (session) => this.providerLaunchShutdown.request(session),
      sessions,
      settleTools: (session) => this.settleSessionToolCalls(session),
      waitForPersistence: () => this.persistence.waitForIdle()
    })
    this.sessions.clear()
    this.runtimeCoordinator.clear()
    for (const session of sessions) this.toolInvocations.forgetSession(session.sessionId)
  }

  prepareApplicationShutdown(): Promise<void> {
    return this.applicationShutdown.prepare()
  }

  completeApplicationShutdown(): Promise<void> {
    return this.applicationShutdown.complete()
  }

  private async suspendRuntimeOwner(owner: AgentSessionRuntimeOwner): Promise<boolean> {
    const session = findOwnedManagedAgentSession(this.sessions.values(), owner)
    if (!session || session.runtime.terminal.status !== 'running') return false
    session.isStopping = true
    this.toolInvocations.beginSessionClosing(session.sessionId)
    try {
      await this.settleSessionToolCalls(session)
      await this.providerLaunchShutdown.request(session)
      await this.terminalRuntime.stop(session.sessionId)
    } catch (error) {
      this.toolInvocations.reopenSession(session.sessionId)
      recordAgentSessionStopFailure(session)
      throw error
    }
    recordAgentTerminalStopped(session, 'suspended')
    unregisterAgentMcpEndpoint(session)
    await disposeAgentLaunchArtifacts(session)
    await this.persistence.waitForIdle()
    session.isStopping = false
    return true
  }

  private async resumeRuntimeOwner(owner: AgentSessionRuntimeOwner): Promise<void> {
    const session = findOwnedManagedAgentSession(this.sessions.values(), owner)
    if (!session || session.runtime.terminal.status !== 'suspended') return

    session.isStopping = false
    this.toolInvocations.reopenSession(session.sessionId)
    try {
      await this.registerMcpEndpoint(session)
      await this.startManagedProcess(session)
    } catch (error) {
      this.toolInvocations.beginSessionClosing(session.sessionId)
      recordAgentSessionStartFailure(session)
      throw error
    }
  }

  private async disposeRuntimeOwner(owner: AgentSessionRuntimeOwner): Promise<void> {
    const entry = [...this.sessions.entries()].find(([, session]) =>
      isOwnedAgentSession(owner, session)
    )
    if (entry) await this.disposeManagedSession(...entry)
  }

  private async reconfigureRuntimeOwner(
    owner: AgentSessionRuntimeOwner,
    command: UpdateWorkspaceAgentMcpCapabilityCommand
  ): Promise<AgentSessionSnapshot | null> {
    const session = findOwnedManagedAgentSession(this.sessions.values(), owner)
    if (!session || session.runtime.terminal.status !== 'running') return null
    await validateManagedAgentRuntimeScope(session, this.scopeValidation)
    if (command.intent === 'reconnect') {
      if (!needsAgentMcpReconnect(session)) return toAgentSessionSnapshot(session)
      if (McpAccess.hasStandbyMcpEndpoint(session)) {
        await this.updateSessionMcp(session, await this.readMcpCategories(), true)
        return toAgentSessionSnapshot(session)
      }
      const recovered = await recoverAgentMcpLaunch(session, {
        canResume: this.providers.require(session.providerId).descriptor.capabilities.resume,
        prepare: (candidate) => this.registerMcpEndpoint(candidate, false),
        settleIdentity: () => this.persistence.waitForIdle(),
        suspend: () => this.suspendRuntimeOwner(owner),
        forget: (id) => this.toolInvocations.forgetSession(id),
        start: async (candidate) => {
          this.sessions.set(candidate.scope.key, candidate)
          await this.updateSessionMcp(
            candidate,
            this.latestMcpCategories ?? candidate.mcpConfiguration?.toolCategories
          )
          await this.startManagedProcess(candidate)
        }
      })
      return toAgentSessionSnapshot(recovered)
    }
    const restoreStandby =
      command.cleancodeMcpEnabled &&
      !session.cleancodeMcpEnabled &&
      McpAccess.hasStandbyMcpEndpoint(session)
    session.cleancodeMcpEnabled = command.cleancodeMcpEnabled
    await this.updateSessionMcp(
      session,
      restoreStandby
        ? await this.readMcpCategories()
        : (this.latestMcpCategories ?? session.mcpConfiguration?.toolCategories),
      restoreStandby ? true : undefined
    )
    return toAgentSessionSnapshot(session)
  }

  async updateMcpCategories(categories: AgentToolCategories): Promise<void> {
    this.latestMcpCategories = categories
    await Promise.all(
      [...this.sessions.values()].map((session) => this.updateSessionMcp(session, categories))
    )
  }

  private async updateSessionMcp(
    session: ManagedAgentSession,
    categories?: AgentToolCategories,
    available?: boolean
  ): Promise<void> {
    if (!session.mcpSupported) return
    const configuration = McpAccess.applyAgentMcpAccess(session, categories, available)
    if (agentMcpDenial(configuration, 'collaboration'))
      this.toolInvocations.cancelWaits(session.sessionId)
    await this.approvalCoordinator.cancelDisallowed(session)
  }

  private async startManagedProcess(session: ManagedAgentSession): Promise<void> {
    if (this.isApplicationShuttingDown) {
      throw createAgentError('AGENT_SESSION_NOT_FOUND', 'Agent session service is shutting down.')
    }
    await validateManagedAgentRuntimeScope(session, this.scopeValidation)
    await this.providerAvailability.inspect(session.providerId, { refresh: true })
    if (this.isApplicationShuttingDown) {
      throw createAgentError('AGENT_SESSION_NOT_FOUND', 'Agent session service is shutting down.')
    }
    const directory = await this.executionDirectories.resolve({
      workspaceDirectory: session.workspaceDirectory,
      executionDirectory: session.executionDirectory ?? session.workspaceDirectory
    })
    if (!directory)
      throw createAgentError(
        'AGENT_SESSION_INVALID',
        'Agent execution directory is no longer available.'
      )
    if (session.executionDirectory) session.executionDirectory = directory
    const processSessionId = session.sessionId
    let exitObserved = false
    session.terminalDirectory = session.executionDirectory ?? session.workspaceDirectory
    beginAgentTerminalRuntime(session)
    try {
      const handle = await this.terminalRuntime.open({
        agentId: session.agentId,
        columns: session.columns,
        gitBranch: session.gitBranch,
        onTerminalExit: (exitCode) => {
          if (session.sessionId !== processSessionId) return
          this.managedActivity.releaseTerminal(processSessionId)
          exitObserved = true
          const shouldCloseTools = !session.isStopping
          if (shouldCloseTools) this.beginSessionToolClosing(session)
          recordAgentTerminalExit(session, processSessionId, exitCode)
          if (shouldCloseTools) void this.settleSessionToolCalls(session)
        },
        projectDirectory: session.projectDirectory,
        projectId: session.projectId,
        rows: session.rows,
        sessionId: processSessionId,
        terminalSourceTheme: session.terminalSourceTheme,
        workspaceDirectory: session.workspaceDirectory,
        ...(session.executionDirectory ? { workingDirectory: session.executionDirectory } : {}),
        workspaceId: session.workspaceId
      })
      if (exitObserved || !recordAgentTerminalRunning(session, processSessionId, handle)) return
      this.managedActivity.registerTerminal(session, handle.viewIdentity)
      if (this.isApplicationShuttingDown) {
        this.beginSessionToolClosing(session)
        return
      }
    } catch (error) {
      recordAgentTerminalStartFailure(session)
      throw error
    }
    await this.providerLaunch.launch(session, false)
  }

  private async readMcpCategories(): Promise<AgentToolCategories> {
    const preferences = await this.providerPreferences.load()
    return this.latestMcpCategories ?? preferences.mcpToolCategories
  }

  private async registerMcpEndpoint(
    session: ManagedAgentSession,
    allowStandby = true
  ): Promise<void> {
    if (this.isApplicationShuttingDown) {
      this.beginSessionToolClosing(session)
      return
    }
    await McpAccess.openAgentMcpAccess(
      session,
      this.mcpServerPort,
      (command) => this.executeMcpTool(command),
      this.toolInvocations,
      () => this.readMcpCategories(),
      allowStandby
    )
  }

  private async disposeManagedSession(
    sessionKey: string,
    session: ManagedAgentSession
  ): Promise<void> {
    this.beginSessionToolClosing(session)
    await this.settleSessionToolCalls(session)
    if (session.isTerminalRunning) {
      await this.providerLaunchShutdown.request(session)
      await this.terminalRuntime.stop(session.sessionId)
      recordAgentTerminalStopped(session, 'exited')
    }
    await disposeAgentLaunchArtifacts(session)
    await this.persistence.waitForIdle()
    this.sessions.delete(sessionKey)
    this.toolInvocations.forgetSession(session.sessionId)
  }
  private findSessionById(sessionId: string): ManagedAgentSession | undefined {
    return [...this.sessions.values()].find((candidate) => candidate.sessionId === sessionId)
  }
  private beginSessionToolClosing(session: ManagedAgentSession): void {
    session.isStopping = true
    session.messageDelivery?.close()
    this.toolInvocations.beginSessionClosing(session.sessionId)
    unregisterAgentMcpEndpoint(session)
  }
  private async settleSessionToolCalls(session: ManagedAgentSession): Promise<void> {
    await this.approvalCoordinator.cancelSession(session.sessionId)
    await this.toolInvocations.waitForSession(session.sessionId)
  }
}
