/// <reference types="vite/client" />
import type {
  AgentMaintenanceSnapshot,
  AgentMaintenanceCommand
} from './contexts/agent/application/dto/AgentMaintenance'
import type { DesktopPreferencesApi, StorageApi } from './platform/ipc/desktopPreferences'
import type {
  PreviewTerminalFileCommand,
  TerminalFilePreview
} from './contexts/run/application/dto/TerminalLink'
import type { DiagramApi } from './contexts/canvas-diagram/application/CanvasDiagrams'
import type { CanvasImageApi } from './contexts/canvas-image/application/CanvasImages'
import type { DesktopWindowControlsApi } from './platform/ipc/desktopWindowControls'
import type { MemoryPressure } from './platform/ipc/memoryPressure'
import type { WorkspaceFileExitApi } from './platform/ipc/workspaceFileChannels'

import type {
  AgentTurnCompletedEvent,
  TerminalAgentActivitySnapshot
} from './contexts/agent/application/dto/AgentActivityProtocol'
import type {
  AgentGraphUpdatedEvent,
  AgentRuntimeChangedEvent,
  AgentSessionInput,
  AgentSessionSnapshot,
  AgentTerminalSourceTheme,
  AgentToolApprovalDecisionResult,
  AgentToolApprovalRequest
} from './contexts/agent/application/dto/AgentSessionProtocol'
import type { WorkspaceBaseBranches } from './contexts/project/application/dto/WorkspaceBaseBranches'
import type {
  AgentNavigationEntry,
  AgentNavigationScope,
  WorkspaceAgentSnapshot
} from './contexts/agent/application/dto/WorkspaceAgentSnapshot'
import type {
  AgentPeerCanvasRequest,
  AgentPeerCanvasResponse
} from './contexts/agent/application/dto/AgentCollaborationProtocol'
import type {
  WorkspaceExternalOpenCapabilitiesSnapshot,
  WorkspaceExternalOpenTarget
} from './contexts/project/application/dto/WorkspaceExternalOpen'
import type {
  CanvasArrangementItemReference,
  CanvasArrangementSnapshot
} from './contexts/canvas-arrangement/application/dto/CanvasArrangementSnapshot'
import type { UpdateWorkspaceAgentMcpCapabilityResult } from './contexts/agent/application/use-cases/UpdateWorkspaceAgentMcpCapabilityUseCase'
import type { UpdateWorkspaceAgentMcpCapabilityCommand } from './contexts/agent/application/ports/WorkspaceAgentRuntimePort'
import type { SaveCanvasLayerOrderCommand } from './contexts/canvas-arrangement/application/use-cases/SaveCanvasLayerOrderUseCase'
import type {
  AgentProviderAvailability,
  AgentProviderDescriptor
} from './contexts/agent/application/ports/AgentProviderContribution'
import type { AgentProviderPreferencesSnapshot } from './contexts/agent/domain/aggregates/AgentProviderPreferences'
import type { UpdateAgentProviderPreferencesCommand } from './contexts/agent/application/use-cases/UpdateAgentProviderPreferencesUseCase'
import type { CreatableAgentProviderSnapshot } from './contexts/agent/application/dto/AgentProviderDiscoverySnapshot'
import type { AgentLayoutSnapshot } from './contexts/agent/domain/aggregates/AgentSession'
import type {
  BatchTerminalRemovalTargetSnapshot,
  BlockGraphSnapshot,
  BlockPositionSnapshot,
  CanvasViewportSnapshot,
  QuickExecutionSlotNumber,
  QuickExecutionTargetSnapshot,
  TerminalBlockSizeSnapshot,
  TerminalExecutionConfigSnapshot
} from './contexts/block-graph/application/dto/BlockGraphSnapshot'
import type {
  BlockTemplateScope,
  BlockTemplateSnapshot
} from './contexts/block-graph/application/dto/BlockTemplateSnapshot'
import type { InstantiateBlockTemplateResult } from './contexts/block-graph/application/use-cases/InstantiateBlockTemplateUseCase'
import type {
  GitBranchNavigationItemSnapshot,
  GitWorktreeNavigationItemSnapshot
} from './contexts/project/application/dto/GitBranchNavigationSnapshot'
import type { ProjectSnapshot } from './contexts/project/application/dto/ProjectSnapshot'
import type { WorkspaceFilesApi } from './contexts/project/application/dto/WorkspaceFiles'
import type { WorkspaceGitApi } from './contexts/project/application/dto/WorkspaceGit'
import type {
  WorkspaceDefaults,
  WorkspaceDefaultsResolution,
  WorkspaceInitializationSnapshot,
  WorkspaceInitializationDetails,
  WorkspaceInitializationResult
} from './contexts/project/application/dto/WorkspaceInitializationDetails'
import type { InitializeWorkspaceContentCommand } from './contexts/project/application/use-cases/InitializeWorkspaceContentUseCase'
import type { BeginEmptyCanvasInitializationCommand } from './contexts/project/application/use-cases/PrepareWorkspaceInitializationUseCase'
import type { TerminalSessionSnapshot } from './contexts/run/application/dto/TerminalSessionSnapshot'
import type { TerminalSourceTheme } from './contexts/run/domain/aggregates/TerminalSession'
import type { TerminalRuntimeAvailabilitySnapshot } from './contexts/run/application/dto/TerminalRuntimeAvailability'
import type { TerminalSnapshot } from './contexts/run/application/dto/TerminalModelSnapshot'
import type { TerminalViewOutputEvent } from './contexts/run/application/ports/TerminalModelPort'
import type {
  TerminalRunEvent,
  TerminalServiceEndpoint
} from './contexts/run/application/dto/TerminalRunEvent'
import type { WorkflowRunSnapshot } from './contexts/run/application/dto/WorkflowRunSnapshot'
import type { TerminalWorkflowEvent } from './contexts/run/application/ports/TerminalWorkflowEventPublisherPort'
import type {
  TerminalExitEvent,
  TerminalOutputEvent,
  TerminalWorkingDirectoryChangedEvent,
  TerminalWorkingDirectorySnapshot
} from './contexts/run/application/ports/TerminalProcessPort'
import type {
  ApplicationQuitConfirmationCommand,
  ApplicationQuitRequest
} from './platform/ipc/applicationQuitChannels'
import type {
  ApplicationDiagnosticsExportCommand,
  ApplicationDiagnosticsExportResult,
  ApplicationDiagnosticsSummary
} from './platform/ipc/applicationDiagnosticsChannels'

import type {
  ListProjectIssuesQuery,
  ProjectIssuesSnapshot,
  ProjectIssueQuery,
  ProjectIssueSnapshot,
  PrepareIssueWorkspaceQuery,
  IssueWorkspaceProgress,
  StartIssueWorkspaceCommand
} from './contexts/project/application/dto/ProjectIssues'

interface WorkbenchSnapshot {
  readonly initialization?: WorkspaceInitializationSnapshot | null
  readonly agents: readonly WorkspaceAgentSnapshot[]
  readonly canvasArrangement: CanvasArrangementSnapshot
  readonly isCurrentProject?: boolean
  readonly project: ProjectSnapshot
  readonly gitWorktrees?: readonly GitWorktreeNavigationItemSnapshot[]
  readonly gitBranches: readonly GitBranchNavigationItemSnapshot[]
  readonly graph: BlockGraphSnapshot
}

import type { ApplicationUpdateSnapshot } from './platform/ipc/applicationUpdateChannels'

import type {
  TodoAgentContent,
  TodoAgentSource,
  TodoApi
} from './contexts/todo/application/ProjectTodos'

declare global {
  interface Window {
    cleancode?: TodoApi & {
      readonly storage?: StorageApi
      readonly preferences?: DesktopPreferencesApi
      readonly canvasDiagrams?: DiagramApi
      readonly canvasImages?: CanvasImageApi
      readonly workspaceFiles?: WorkspaceFilesApi
      readonly workspaceGit?: WorkspaceGitApi
      readonly workspaceFileExit?: WorkspaceFileExitApi
      prepareTodoForAgent(command: TodoAgentSource): Promise<TodoAgentContent>
      appName: 'cleancode'
      getApplicationUpdate(): Promise<ApplicationUpdateSnapshot>
      checkApplicationUpdate(): Promise<ApplicationUpdateSnapshot>
      downloadApplicationUpdate(command: {
        readonly version: string
      }): Promise<ApplicationUpdateSnapshot>
      claimApplicationUpdatePrompt(command: { readonly version: string }): Promise<boolean>
      installApplicationUpdate(command: {
        readonly version: string
      }): Promise<ApplicationUpdateSnapshot>
      onApplicationUpdateChanged(listener: (event: ApplicationUpdateSnapshot) => void): () => void
      exportApplicationDiagnostics(
        command: ApplicationDiagnosticsExportCommand
      ): Promise<ApplicationDiagnosticsExportResult>
      getApplicationDiagnosticsSummary(): Promise<ApplicationDiagnosticsSummary>
      getApplicationRepositoryStars(): Promise<number>
      showApplicationQuitConfirmation(command: ApplicationQuitConfirmationCommand): Promise<boolean>
      getPathForFile(file: File): string
      readonly desktopWindowControls?: DesktopWindowControlsApi
      getWindowFullScreenState(): Promise<boolean>
      onMemoryPressure(listener: (pressure: MemoryPressure) => void): () => void
      onWindowFullScreenStateChange(listener: (isFullScreen: boolean) => void): () => void
      onApplicationQuitRequested(listener: (request: ApplicationQuitRequest) => void): () => void
      listWorkbenches(): Promise<WorkbenchSnapshot[]>
      getWorkspaceDefaults(command: {
        readonly projectDirectory: string
      }): Promise<WorkspaceDefaultsResolution>
      saveWorkspaceDefaults(command: {
        readonly projectDirectory: string
        readonly defaults: WorkspaceDefaults
      }): Promise<WorkspaceDefaultsResolution>
      cancelWorkspaceInitialization(command: {
        readonly projectDirectory: string
        readonly initializationId: string
      }): Promise<void>
      listWorkspaceBaseBranches(command: {
        readonly projectDirectory: string
      }): Promise<WorkspaceBaseBranches>
      listWorkspaceInitializations(command: {
        readonly projectDirectory: string
        readonly workspaceId?: string
      }): Promise<readonly WorkspaceInitializationDetails[]>
      beginWorkspaceInitialization(
        command: BeginEmptyCanvasInitializationCommand
      ): Promise<WorkspaceInitializationDetails>
      applyWorkspaceInitialization(
        command: InitializeWorkspaceContentCommand
      ): Promise<WorkspaceInitializationResult>
      listProjectIssues(query: ListProjectIssuesQuery): Promise<ProjectIssuesSnapshot>
      getProjectIssue(query: ProjectIssueQuery): Promise<ProjectIssueSnapshot>
      configureProjectIssues(command: {
        projectDirectory: string
        repository: string
      }): Promise<ProjectSnapshot>
      startIssueWorkspace(command: StartIssueWorkspaceCommand): Promise<WorkbenchSnapshot>
      prepareIssueWorkspace(query: PrepareIssueWorkspaceQuery): Promise<void>
      onIssueWorkspaceProgress(listener: (event: IssueWorkspaceProgress) => void): () => void
      addProject(): Promise<WorkbenchSnapshot | null>
      removeProject(command: { readonly projectDirectory: string }): Promise<WorkbenchSnapshot[]>
      reorderProject(command: {
        readonly projectDirectory: string
        readonly beforeProjectDirectory: string | null
      }): Promise<WorkbenchSnapshot[]>
      createBranchWorkspace(command: {
        readonly baseBranch?: string
        readonly selectWorkspace?: false
        readonly requestId?: string
        readonly defaults?: WorkspaceDefaults
        readonly projectDirectory: string
        readonly branchName: string
      }): Promise<WorkbenchSnapshot>
      switchBranchWorkspace(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
      }): Promise<WorkbenchSnapshot>
      archiveBranchWorkspace(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly lockedWorktreeConfirmation?: { readonly lockReason: string | null }
      }): Promise<WorkbenchSnapshot>
      checkoutMainWorkspaceBranch(command: {
        readonly projectDirectory: string
        readonly branchName: string
      }): Promise<WorkbenchSnapshot>
      synchronizeProjectGitState(command: {
        readonly projectDirectory: string
      }): Promise<WorkbenchSnapshot | null>
      getWorkspaceExternalOpenCapabilities(): Promise<WorkspaceExternalOpenCapabilitiesSnapshot>
      openWorkspaceExternally(command: {
        readonly projectDirectory: string
        readonly target: WorkspaceExternalOpenTarget
        readonly workspaceId: string
      }): Promise<void>
      manageAgentProviders(command: AgentMaintenanceCommand): Promise<AgentMaintenanceSnapshot>
      onAgentMaintenanceChanged(listener: (snapshot: AgentMaintenanceSnapshot) => void): () => void
      inspectAgentProvider(command: {
        readonly providerId: string
      }): Promise<AgentProviderAvailability>
      getAgentProviderPreferences(): Promise<AgentProviderPreferencesSnapshot>
      updateAgentProviderPreferences(
        command: UpdateAgentProviderPreferencesCommand
      ): Promise<AgentProviderPreferencesSnapshot>
      discoverCreatableAgentProviders(command?: {
        readonly refresh?: boolean
      }): Promise<readonly CreatableAgentProviderSnapshot[]>
      listAgentActivities(): Promise<readonly TerminalAgentActivitySnapshot[]>
      listAgentNavigation(
        scopes: readonly AgentNavigationScope[]
      ): Promise<readonly AgentNavigationEntry[]>
      listAgentProviders(): Promise<readonly AgentProviderDescriptor[]>
      attachAgentSession(command: {
        readonly agentId: string
        readonly agentName?: string
        readonly columns?: number
        readonly gitBranch?: string | null
        readonly persistenceMode?: 'ephemeral' | 'persistent'
        readonly projectDirectory: string
        readonly projectId: string
        readonly providerId?: string
        readonly restartMode?: 'new' | 'retry'
        readonly rows?: number
        readonly terminalSourceTheme: AgentTerminalSourceTheme
        readonly workspaceDirectory: string
        readonly workspaceId: string
      }): Promise<AgentSessionSnapshot>
      updateAgentSessionMetadata(command: {
        readonly agentId: string
        readonly agentName: string
        readonly sessionId: string
      }): Promise<boolean>
      createWorkspaceAgent(command: {
        readonly agentId: string
        readonly gitBranch: string | null
        readonly initialPosition: { readonly x: number; readonly y: number }
        readonly projectDirectory: string
        readonly projectId: string
        readonly providerId: string
        readonly workspaceDirectory: string
        readonly workspaceId: string
      }): Promise<WorkspaceAgentSnapshot>
      onAgentPeerCreationRequested(listener: (event: AgentPeerCanvasRequest) => void): () => void
      completeAgentPeerCreation(command: AgentPeerCanvasResponse): Promise<boolean>
      renameWorkspaceAgent(command: {
        readonly agentId: string
        readonly name: string
        readonly projectId: string
        readonly workspaceId: string
      }): Promise<WorkspaceAgentSnapshot>
      updateWorkspaceAgentLayout(command: {
        readonly agentId: string
        readonly layout: AgentLayoutSnapshot
        readonly projectId: string
        readonly workspaceId: string
      }): Promise<WorkspaceAgentSnapshot>
      updateWorkspaceAgentMcpCapability(
        command: UpdateWorkspaceAgentMcpCapabilityCommand
      ): Promise<UpdateWorkspaceAgentMcpCapabilityResult>
      removeWorkspaceAgent(command: {
        readonly agentId: string
        readonly projectId: string
        readonly workspaceId: string
      }): Promise<readonly WorkspaceAgentSnapshot[]>
      writeAgentSession(command: AgentSessionInput): Promise<void>
      resizeAgentSession(command: {
        readonly columns: number
        readonly rows: number
        readonly sessionId: string
      }): Promise<void>
      disposeAgentWorkspaceSession(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
      }): Promise<void>
      disposeProjectAgentSessions(command: { readonly projectDirectory: string }): Promise<void>
      approveAgentTool(command: {
        readonly approvalId: string
      }): Promise<AgentToolApprovalDecisionResult>
      rejectAgentTool(command: { readonly approvalId: string }): Promise<void>
      replayAgentToolApprovals(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
      }): Promise<void>
      onAgentActivityChanged(
        listener: (snapshot: TerminalAgentActivitySnapshot) => void
      ): () => void
      onAgentTurnCompleted(listener: (completion: AgentTurnCompletedEvent) => void): () => void
      onAgentRuntimeChanged(listener: (event: AgentRuntimeChangedEvent) => void): () => void
      onAgentGraphUpdated(listener: (event: AgentGraphUpdatedEvent) => void): () => void
      onAgentToolApprovalRequested(listener: (event: AgentToolApprovalRequest) => void): () => void
      createCanvasStack(command: {
        readonly anchor: { readonly x: number; readonly y: number }
        readonly items: readonly CanvasArrangementItemReference[]
        readonly projectDirectory: string
        readonly projectId: string
        readonly stackId: string
        readonly workspaceId: string
      }): Promise<CanvasArrangementSnapshot>
      saveCanvasLayerOrder(command: SaveCanvasLayerOrderCommand): Promise<CanvasArrangementSnapshot>
      moveCanvasStack(command: {
        readonly anchor: { readonly x: number; readonly y: number }
        readonly projectDirectory: string
        readonly projectId: string
        readonly stackId: string
        readonly workspaceId: string
      }): Promise<CanvasArrangementSnapshot>
      removeCanvasStack(command: {
        readonly projectDirectory: string
        readonly projectId: string
        readonly stackId: string
        readonly workspaceId: string
      }): Promise<CanvasArrangementSnapshot>
      createTerminalBlock(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly name: string
        readonly description: string
        readonly position: BlockPositionSnapshot
        readonly terminalGroupId?: string
      }): Promise<BlockGraphSnapshot>
      addQuickExecutionTarget(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly target: QuickExecutionTargetSnapshot
      }): Promise<BlockGraphSnapshot>
      bindQuickExecutionSlot(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly number: QuickExecutionSlotNumber
        readonly target: QuickExecutionTargetSnapshot
      }): Promise<BlockGraphSnapshot>
      clearQuickExecutionSlot(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly number: QuickExecutionSlotNumber
      }): Promise<BlockGraphSnapshot>
      reorderQuickExecutionSlots(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly sourceNumber: QuickExecutionSlotNumber
        readonly destinationNumber: QuickExecutionSlotNumber
      }): Promise<BlockGraphSnapshot>
      createTerminalGroup(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly name: string
        readonly position: BlockPositionSnapshot
      }): Promise<BlockGraphSnapshot>
      connectTerminalBlocks(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly sourceBlockId: string
        readonly targetBlockId: string
      }): Promise<BlockGraphSnapshot>
      disconnectTerminalBlocks(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly connectionId: string
      }): Promise<BlockGraphSnapshot>
      updateTerminalBlockMetadata(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly blockId: string
        readonly name: string
        readonly description: string
        readonly launchCommand: string
      }): Promise<BlockGraphSnapshot>
      updateTerminalExecutionConfig(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly blockId: string
        readonly executionConfig: TerminalExecutionConfigSnapshot
      }): Promise<BlockGraphSnapshot>
      updateTerminalDefinition(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly blockId: string
        readonly name: string
        readonly description: string
        readonly launchCommand: string
        readonly executionConfig: TerminalExecutionConfigSnapshot
      }): Promise<BlockGraphSnapshot>
      updateTerminalGroupMetadata(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly terminalGroupId: string
        readonly name: string
      }): Promise<BlockGraphSnapshot>
      setTerminalGroupCollapsed(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly terminalGroupId: string
        readonly isCollapsed: boolean
      }): Promise<BlockGraphSnapshot>
      moveTerminalWorkflowToGroup(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly scope?: 'terminal' | 'workflow'
        readonly expectedBlockIds?: readonly string[]
        readonly blockId: string
        readonly targetTerminalGroupId: string | null
        readonly position: BlockPositionSnapshot
      }): Promise<BlockGraphSnapshot>
      dissolveTerminalGroup(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly terminalGroupId: string
      }): Promise<BlockGraphSnapshot>
      resizeTerminalBlock(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly blockId: string
        readonly position: BlockPositionSnapshot
        readonly isCollapsed?: boolean
        readonly size: TerminalBlockSizeSnapshot
      }): Promise<BlockGraphSnapshot>
      updateGraphViewport(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly viewport: CanvasViewportSnapshot
      }): Promise<BlockGraphSnapshot>
      moveBlock(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly blockId: string
        readonly position: BlockPositionSnapshot
      }): Promise<BlockGraphSnapshot>
      moveTerminalGroup(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly terminalGroupId: string
        readonly position: BlockPositionSnapshot
      }): Promise<BlockGraphSnapshot>
      deleteBlock(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly blockId: string
      }): Promise<BlockGraphSnapshot>
      deleteTerminalScope(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly target: BatchTerminalRemovalTargetSnapshot
      }): Promise<BlockGraphSnapshot>
      listBlockTemplates(command: {
        readonly scope: BlockTemplateScope
      }): Promise<readonly BlockTemplateSnapshot[]>
      saveBlockTemplate(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly selectedBlockIds: readonly string[]
        readonly name: string
        readonly description: string
        readonly scope: BlockTemplateScope
      }): Promise<BlockTemplateSnapshot>
      updateBlockTemplate(command: {
        readonly templateId: string
        readonly name: string
        readonly description: string
      }): Promise<BlockTemplateSnapshot>
      moveBlockTemplate(command: {
        readonly templateId: string
        readonly scope: BlockTemplateScope
      }): Promise<BlockTemplateSnapshot>
      deleteBlockTemplate(command: { readonly templateId: string }): Promise<void>
      instantiateBlockTemplate(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly templateId: string
        readonly origin: BlockPositionSnapshot
      }): Promise<InstantiateBlockTemplateResult>
      startTerminal(command: {
        readonly projectId: string
        readonly projectDirectory: string
        readonly terminalBlockId: string
        readonly workspaceId: string
        readonly workspaceDirectory: string
        readonly gitBranch: string | null
        readonly terminalSourceTheme: TerminalSourceTheme
        readonly shell?: string
        readonly columns?: number
        readonly rows?: number
      }): Promise<TerminalSessionSnapshot>
      launchTerminal(command: {
        readonly projectId: string
        readonly projectDirectory: string
        readonly terminalBlockId: string
        readonly workspaceId: string
        readonly workspaceDirectory: string
        readonly gitBranch: string | null
        readonly terminalSourceTheme: TerminalSourceTheme
        readonly shell?: string
        readonly columns?: number
        readonly rows?: number
      }): Promise<{
        readonly session: TerminalSessionSnapshot
        readonly endpoint: TerminalServiceEndpoint | null
      }>
      openTerminalServiceEndpoint(command: {
        readonly runId: string
        readonly sessionId: string
        readonly generation: number
      }): Promise<void>
      previewTerminalFile(command: PreviewTerminalFileCommand): Promise<TerminalFilePreview | null>
      requestTerminalPaste(): Promise<void>
      openTerminalLink(command: {
        readonly projectId: string
        readonly workspaceId: string
        readonly blockId: string
        readonly sessionId: string
        readonly runId: string
        readonly generation: number
        readonly viewId: string
        readonly owner?: { readonly id: string; readonly kind: 'agent' | 'block' }
        readonly rawTarget: string
      }): Promise<
        | { readonly kind: 'external'; readonly target: string }
        | {
            readonly kind: 'local'
            readonly target: string
            readonly line?: number
            readonly column?: number
          }
      >
      writeTerminal(command: {
        readonly sessionId: string
        readonly input: string
      }): Promise<TerminalSessionSnapshot>
      resizeTerminal(command: {
        readonly sessionId: string
        readonly columns: number
        readonly rows: number
      }): Promise<TerminalSessionSnapshot>
      interruptTerminal(command: { readonly sessionId: string }): Promise<TerminalSessionSnapshot>
      listTerminalSessions(command: {
        readonly sessionIds: readonly string[]
      }): Promise<TerminalSessionSnapshot[]>
      getTerminalRuntimeAvailability(): Promise<TerminalRuntimeAvailabilitySnapshot>
      retryTerminalRuntime(): Promise<TerminalRuntimeAvailabilitySnapshot>
      listRecoveredTerminalSessions(): Promise<TerminalSessionSnapshot[]>
      listRecoveredTerminalServiceEndpoints(): Promise<
        readonly { readonly sessionId: string; readonly endpoint: TerminalServiceEndpoint }[]
      >
      setTerminalRetention(command: {
        readonly sessionId: string
        readonly retentionPolicy: 'terminate-on-application-exit' | 'keep-after-application-exit'
      }): Promise<TerminalSessionSnapshot>
      listTerminalWorkingDirectories(command: {
        readonly sessionIds: readonly string[]
      }): Promise<TerminalWorkingDirectorySnapshot[]>
      terminateTerminal(command: {
        readonly sessionId: string
      }): Promise<TerminalSessionSnapshot | null>
      attachTerminalView(command: {
        readonly projectId: string
        readonly workspaceId: string
        readonly blockId: string
        readonly sessionId: string
        readonly runId: string
        readonly generation: number
        readonly viewId: string
        readonly owner?: { readonly id: string; readonly kind: 'agent' | 'block' }
      }): Promise<TerminalSnapshot>
      detachTerminalView(command: {
        readonly projectId: string
        readonly workspaceId: string
        readonly blockId: string
        readonly sessionId: string
        readonly runId: string
        readonly generation: number
        readonly viewId: string
      }): Promise<void>
      updateTerminalScrollback(command: {
        readonly scrollbackRows: 1000 | 5000 | 10000
      }): Promise<void>
      startTerminalWorkflow(command: {
        readonly projectId: string
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly workspaceDirectory: string
        readonly gitBranch: string | null
        readonly terminalSourceTheme: TerminalSourceTheme
        readonly scope:
          | { readonly type: 'full' }
          | { readonly type: 'from-block'; readonly blockId: string }
          | { readonly type: 'terminal-group'; readonly terminalGroupId: string }
          | { readonly type: 'block-set'; readonly blockIds: readonly string[] }
        readonly shell?: string
        readonly columns?: number
        readonly rows?: number
      }): Promise<WorkflowRunSnapshot>
      stopTerminalWorkflow(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
        readonly runId: string
      }): Promise<WorkflowRunSnapshot | null>
      getTerminalWorkflows(command: {
        readonly projectDirectory: string
        readonly workspaceId: string
      }): Promise<readonly WorkflowRunSnapshot[]>
      onTerminalWorkflowEvent(listener: (event: TerminalWorkflowEvent) => void): () => void
      onTerminalRunEvent(listener: (event: TerminalRunEvent) => void): () => void
      onTerminalOutput(listener: (event: TerminalOutputEvent) => void): () => void
      onTerminalViewOutput(listener: (event: TerminalViewOutputEvent) => void): () => void
      onTerminalSessionUpdated(listener: (session: TerminalSessionSnapshot) => void): () => void
      onTerminalWorkingDirectoryChanged(
        listener: (event: TerminalWorkingDirectoryChangedEvent) => void
      ): () => void
      onTerminalRuntimeAvailability(
        listener: (availability: TerminalRuntimeAvailabilitySnapshot) => void
      ): () => void
      onTerminalExit(listener: (event: TerminalExitEvent) => void): () => void
    }
  }
}

export {}
