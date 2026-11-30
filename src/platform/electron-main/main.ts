import { createProjectError } from '../../contexts/project/application/errors/ProjectErrors'
import { FindProjectByDirectoryUseCase } from '../../contexts/project/application/use-cases/FindProjectByDirectoryUseCase'
import { FindDefaultGraphSnapshotUseCase } from '../../contexts/block-graph/application/use-cases/FindDefaultGraphSnapshotUseCase'
import { createAgentSessionRuntime } from './createAgentSessionRuntime'
import { registerProjectTodos } from './projectTodosRuntime'
import { registerProjectIssuesRuntime } from './projectIssuesRuntime'
import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createAgentWorkspaceRuntime } from './createAgentWorkspaceRuntime'
import { DiscoverCreatableAgentProvidersUseCase } from '../../contexts/agent/application/use-cases/DiscoverCreatableAgentProvidersUseCase'
import { ExecuteAgentToolUseCase } from '../../contexts/agent/application/use-cases/ExecuteAgentToolUseCase'
import { AgentProviderAvailabilityService } from '../../contexts/agent/application/services/AgentProviderAvailabilityService'
import { AgentProviderRegistry } from '../../contexts/agent/application/services/AgentProviderRegistry'
import { InspectAgentProviderUseCase } from '../../contexts/agent/application/use-cases/InspectAgentProviderUseCase'
import { ListAgentProvidersUseCase } from '../../contexts/agent/application/use-cases/ListAgentProvidersUseCase'
import { GetAgentProviderPreferencesUseCase } from '../../contexts/agent/application/use-cases/GetAgentProviderPreferencesUseCase'
import { RemoveWorkspaceAgentUseCase } from '../../contexts/agent/application/use-cases/RemoveWorkspaceAgentUseCase'
import { UpdateAgentProviderPreferencesUseCase } from '../../contexts/agent/application/use-cases/UpdateAgentProviderPreferencesUseCase'
import { UpdateWorkspaceAgentMcpCapabilityUseCase } from '../../contexts/agent/application/use-cases/UpdateWorkspaceAgentMcpCapabilityUseCase'
import { BlockGraphAgentToolAdapter } from '../../contexts/agent/infrastructure/block-graph/BlockGraphAgentToolAdapter'
import { FileSystemAgentAuditRepository } from '../../contexts/agent/infrastructure/persistence/FileSystemAgentAuditRepository'
import { FileSystemAgentProviderPreferencesRepository } from '../../contexts/agent/infrastructure/persistence/FileSystemAgentProviderPreferencesRepository'
import { FileSystemAgentSessionRepository } from '../../contexts/agent/infrastructure/persistence/FileSystemAgentSessionRepository'
import { createBuiltinAgentProviderContributions } from '../../contexts/agent/infrastructure/providers/catalog/BuiltinAgentProviderCatalog'
import { NodeAgentProviderShellPathHydrator } from '../../contexts/agent/infrastructure/providers/shared/NodeAgentProviderShellPathHydrator'
import { AddQuickExecutionTargetUseCase } from '../../contexts/block-graph/application/use-cases/AddQuickExecutionTargetUseCase'
import { ArrangeTerminalLayoutUseCase } from '../../contexts/block-graph/application/use-cases/ArrangeTerminalLayoutUseCase'
import { BindQuickExecutionSlotUseCase } from '../../contexts/block-graph/application/use-cases/BindQuickExecutionSlotUseCase'
import { BuildTerminalWorkflowPlanUseCase } from '../../contexts/block-graph/application/use-cases/BuildTerminalWorkflowPlanUseCase'
import { ConnectTerminalBlocksUseCase } from '../../contexts/block-graph/application/use-cases/ConnectTerminalBlocksUseCase'
import { CreateTerminalBlockUseCase } from '../../contexts/block-graph/application/use-cases/CreateTerminalBlockUseCase'
import { CreateTerminalGroupUseCase } from '../../contexts/block-graph/application/use-cases/CreateTerminalGroupUseCase'
import { CreateTerminalWorkflowUseCase } from '../../contexts/block-graph/application/use-cases/CreateTerminalWorkflowUseCase'
import { ClearQuickExecutionSlotUseCase } from '../../contexts/block-graph/application/use-cases/ClearQuickExecutionSlotUseCase'
import { ReorderQuickExecutionSlotsUseCase } from '../../contexts/block-graph/application/use-cases/ReorderQuickExecutionSlotsUseCase'
import { DeleteBlockUseCase } from '../../contexts/block-graph/application/use-cases/DeleteBlockUseCase'
import { DeleteTerminalScopeUseCase } from '../../contexts/block-graph/application/use-cases/DeleteTerminalScopeUseCase'
import { DissolveTerminalGroupUseCase } from '../../contexts/block-graph/application/use-cases/DissolveTerminalGroupUseCase'
import { DisconnectTerminalBlocksUseCase } from '../../contexts/block-graph/application/use-cases/DisconnectTerminalBlocksUseCase'
import { GetDefaultGraphUseCase } from '../../contexts/block-graph/application/use-cases/GetDefaultGraphUseCase'
import { GetTerminalLaunchPlanUseCase } from '../../contexts/block-graph/application/use-cases/GetTerminalLaunchPlanUseCase'
import { MoveBlockUseCase } from '../../contexts/block-graph/application/use-cases/MoveBlockUseCase'
import { MoveTerminalGroupUseCase } from '../../contexts/block-graph/application/use-cases/MoveTerminalGroupUseCase'
import { MoveTerminalWorkflowToGroupUseCase } from '../../contexts/block-graph/application/use-cases/MoveTerminalWorkflowToGroupUseCase'
import { ResizeTerminalBlockUseCase } from '../../contexts/block-graph/application/use-cases/ResizeTerminalBlockUseCase'
import { SetTerminalGroupCollapsedUseCase } from '../../contexts/block-graph/application/use-cases/SetTerminalGroupCollapsedUseCase'
import { UpdateGraphViewportUseCase } from '../../contexts/block-graph/application/use-cases/UpdateGraphViewportUseCase'
import { UpdateTerminalGroupMetadataUseCase } from '../../contexts/block-graph/application/use-cases/UpdateTerminalGroupMetadataUseCase'
import { UpdateTerminalBlockMetadataUseCase } from '../../contexts/block-graph/application/use-cases/UpdateTerminalBlockMetadataUseCase'
import { UpdateTerminalExecutionConfigUseCase } from '../../contexts/block-graph/application/use-cases/UpdateTerminalExecutionConfigUseCase'
import { UpdateTerminalDefinitionUseCase } from '../../contexts/block-graph/application/use-cases/UpdateTerminalDefinitionUseCase'
import type { BlockGraphSnapshot } from '../../contexts/block-graph/application/dto/BlockGraphSnapshot'
import { FileSystemBlockGraphRepository } from '../../contexts/block-graph/infrastructure/filesystem/FileSystemBlockGraphRepository'
import { FileSystemBlockTemplateRepository } from '../../contexts/block-graph/infrastructure/filesystem/FileSystemBlockTemplateRepository'
import { ListGitBranchNavigationUseCase } from '../../contexts/project/application/use-cases/ListGitBranchNavigationUseCase'
import { ListRememberedProjectsUseCase } from '../../contexts/project/application/use-cases/ListRememberedProjectsUseCase'
import { ProjectWorkspaceTransactionCoordinator } from '../../contexts/project/application/use-cases/ProjectWorkspaceTransactionCoordinator'
import { ValidateProjectWorkspaceScopeUseCase } from '../../contexts/project/application/use-cases/ValidateProjectWorkspaceScopeUseCase'
import type { ProjectSnapshot } from '../../contexts/project/application/dto/ProjectSnapshot'
import { FileSystemBranchWorkspaceDirectoryResolver } from '../../contexts/project/infrastructure/filesystem/FileSystemBranchWorkspaceDirectoryResolver'
import { createProjectRegistryProvider } from './projectRegistryRuntime'
import {
  FileSystemProjectRepository,
  inferProjectName
} from '../../contexts/project/infrastructure/filesystem/FileSystemProjectRepository'
import { GitCliWorkspaceAdapter } from '../../contexts/project/infrastructure/filesystem/GitCliWorkspaceAdapter'
import { BlockGraphTerminalLaunchPlanAdapter } from '../../contexts/run/infrastructure/block-graph/BlockGraphTerminalLaunchPlanAdapter'
import { BlockGraphTerminalWorkflowPlanAdapter } from '../../contexts/run/infrastructure/block-graph/BlockGraphTerminalWorkflowPlanAdapter'

import { consoleLogger } from '../logging/ConsoleLogSink'
import { registerAgentIpcHandlers } from './agentIpcHandlers'
import { createAgentLifecycle, disposeRuntime } from './agentRuntimeLifecycleAdapter'
import { createAgentRuntimeScopeValidation } from './agentRuntimeScopeValidationAdapter'
import { AgentWorkspaceCreationScopeAdapter } from './agentWorkspaceCreationScopeAdapter'
import { createProjectLifecycleUseCases } from './projectLifecycleUseCases'
import { createRunRuntimeScopeValidation } from './runRuntimeScopeValidationAdapter'
import { createRunRuntime } from './runRuntimeComposition'
import { createDisabledAgentSessionSnapshot } from './createDisabledAgentSessionSnapshot'
import { createMainWindow } from './createMainWindow'
import { resolveElectronWindowPolicy } from './electronWindowPolicy'
import { resolveAppIconPath } from './appIconPath'
import { registerBlockGraphIpcHandlers } from './blockGraphIpcHandlers'
import { createBlockTemplateRuntime } from './blockTemplateRuntimeComposition'
import { createWorkspaceInitializationRuntime } from './workspaceInitializationRuntime'
import { createCanvasArrangementRuntime } from './canvasArrangementRuntimeComposition'
import { registerProjectIpcHandlers } from './projectIpcHandlers'
import { openProjectDirectoryPicker, resolveProjectPickerDirectory } from './projectDirectoryPicker'
import { registerTerminalIpcHandlers } from './terminalIpcHandlers'
import { registerTerminalWorkflowIpcHandlers } from './terminalWorkflowIpcHandlers'
import {
  createElectronArchiveFileSystem,
  resolveTerminalProviderRuntimeRootDirectory,
  TerminalProviderRuntimeImageManager
} from './terminalProviderRuntimeImage'
import { loadRememberedWorkbenchList } from './loadRememberedWorkbenchList'
import { createManagedServiceOwnerResolver } from './managedServiceOwnerResolver'
import { createApplicationRuntimeShutdownCoordinator } from './applicationRuntimeShutdown'
import { configureApplicationQuitConfirmation as configureQuitConfirmation } from './applicationQuitConfirmation'
import { configureApplicationUpdates } from './applicationUpdateRuntime'
import { bindApplicationQuitLifecycle } from './applicationQuitLifecycle'
import { configureApplicationDiagnostics } from './applicationDiagnosticsRuntime'
import { configureApplicationRepository } from './applicationRepositoryRuntime'
import { registerDesktopWindowIpc } from './desktopWindowControls'
import { configureElectronRuntimeDataDirectories } from './runtimeDataDirectoryBootstrap'
import { shouldAcquireSingleInstanceLock } from './singleInstancePolicy'
import { createMainAgentActivityRuntime } from './mainAgentActivityRuntime'
import {
  logProviderRuntimeImageMaterializationError,
  logProviderRuntimeImagePruneError
} from './terminalProviderRuntimeLogging'
import type { WorkbenchSnapshot } from './WorkbenchSnapshot'

configureElectronRuntimeDataDirectories(app)

const acquiresSingleInstanceLock = shouldAcquireSingleInstanceLock(process.env)
const isPrimaryAppInstance = !acquiresSingleInstanceLock || app.requestSingleInstanceLock()
if (!isPrimaryAppInstance) app.quit()

if (acquiresSingleInstanceLock) {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0]
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  })
}

const appStateDirectoryPath =
  process.env.CLEANCODE_TEST_APP_STATE_DIRECTORY ??
  join(app.getPath('userData'), 'project-state-v2')
const mainModuleDirectory = dirname(fileURLToPath(import.meta.url))
const terminalProviderStateDirectoryPath = join(appStateDirectoryPath, 'terminal-runtime-provider')
const terminalProviderEntryPath = join(mainModuleDirectory, 'terminal-runtime-provider.js')
const terminalProviderRuntimeImage = new TerminalProviderRuntimeImageManager({
  archiveFileSystem: createElectronArchiveFileSystem(),
  applicationVersion: app.getVersion(),
  architecture: process.arch,
  electronVersion: process.versions.electron ?? 'unknown',
  executablePath: process.execPath,
  isPackaged: app.isPackaged,
  platform: process.platform,
  providerEntryPath: terminalProviderEntryPath,
  providerStateDirectory: terminalProviderStateDirectoryPath,
  resourcesPath: process.resourcesPath,
  runtimeRootDirectory: resolveTerminalProviderRuntimeRootDirectory({
    allowTestDirectory: ['0', '1'].includes(process.env.CLEANCODE_TEST_BACKGROUND_E2E ?? ''),
    localAppDataDirectory: process.env.LOCALAPPDATA,
    platform: process.platform,
    providerStateDirectory: terminalProviderStateDirectoryPath,
    testDirectory: process.env.CLEANCODE_TEST_TERMINAL_PROVIDER_RUNTIME_DIRECTORY,
    testStateDirectory: appStateDirectoryPath,
    temporaryDirectory: app.getPath('temp'),
    userDataDirectory: app.getPath('userData')
  }),
  onFailure: logProviderRuntimeImageMaterializationError
})
consoleLogger.configureFile(join(appStateDirectoryPath, 'logs', 'main.log'))
configureApplicationDiagnostics(appStateDirectoryPath, terminalProviderStateDirectoryPath)
configureApplicationRepository()
const projectRepository = new FileSystemProjectRepository(appStateDirectoryPath)
const getProjectRegistryRepository = createProjectRegistryProvider(appStateDirectoryPath)
const graphRepository = new FileSystemBlockGraphRepository(appStateDirectoryPath)
const canvasArrangementRuntime = createCanvasArrangementRuntime(appStateDirectoryPath)
const blockTemplateRepository = new FileSystemBlockTemplateRepository(
  join(appStateDirectoryPath, 'block-template-library.json')
)
const findProjectByDirectoryUseCase = new FindProjectByDirectoryUseCase(projectRepository)
const findDefaultGraphSnapshotUseCase = new FindDefaultGraphSnapshotUseCase(graphRepository)
const resolveManagedServiceOwner = createManagedServiceOwnerResolver(
  findProjectByDirectoryUseCase,
  findDefaultGraphSnapshotUseCase
)
const gitWorkspaceAdapter = new GitCliWorkspaceAdapter()
const branchWorkspaceDirectoryResolver = new FileSystemBranchWorkspaceDirectoryResolver()
const listGitBranchNavigationUseCase = new ListGitBranchNavigationUseCase(
  projectRepository,
  gitWorkspaceAdapter
)
const getDefaultGraphUseCase = new GetDefaultGraphUseCase(graphRepository)
const arrangeTerminalLayoutUseCase = new ArrangeTerminalLayoutUseCase(graphRepository)
const createTerminalBlockUseCase = new CreateTerminalBlockUseCase(graphRepository)
const createTerminalGroupUseCase = new CreateTerminalGroupUseCase(graphRepository)
const createTerminalWorkflowUseCase = new CreateTerminalWorkflowUseCase(graphRepository)
const addQuickExecutionTargetUseCase = new AddQuickExecutionTargetUseCase(graphRepository)
const bindQuickExecutionSlotUseCase = new BindQuickExecutionSlotUseCase(graphRepository)
const clearQuickExecutionSlotUseCase = new ClearQuickExecutionSlotUseCase(graphRepository)
const reorderQuickExecutionSlotsUseCase = new ReorderQuickExecutionSlotsUseCase(graphRepository)
const connectTerminalBlocksUseCase = new ConnectTerminalBlocksUseCase(graphRepository)
const disconnectTerminalBlocksUseCase = new DisconnectTerminalBlocksUseCase(graphRepository)
const moveBlockUseCase = new MoveBlockUseCase(graphRepository)
const moveTerminalGroupUseCase = new MoveTerminalGroupUseCase(graphRepository)
const moveTerminalWorkflowToGroupUseCase = new MoveTerminalWorkflowToGroupUseCase(graphRepository)
const dissolveTerminalGroupUseCase = new DissolveTerminalGroupUseCase(graphRepository)
const resizeTerminalBlockUseCase = new ResizeTerminalBlockUseCase(graphRepository)
const setTerminalGroupCollapsedUseCase = new SetTerminalGroupCollapsedUseCase(graphRepository)
const updateGraphViewportUseCase = new UpdateGraphViewportUseCase(graphRepository)
const updateTerminalGroupMetadataUseCase = new UpdateTerminalGroupMetadataUseCase(graphRepository)
const updateTerminalBlockMetadataUseCase = new UpdateTerminalBlockMetadataUseCase(graphRepository)
const updateTerminalExecutionConfigUseCase = new UpdateTerminalExecutionConfigUseCase(
  graphRepository
)
const updateTerminalDefinitionUseCase = new UpdateTerminalDefinitionUseCase(graphRepository)
const blockTemplates = createBlockTemplateRuntime(graphRepository, blockTemplateRepository)
const buildTerminalWorkflowPlanUseCase = new BuildTerminalWorkflowPlanUseCase(graphRepository)
const getTerminalLaunchPlanUseCase = new GetTerminalLaunchPlanUseCase(graphRepository)
const agentActivityRuntime = createMainAgentActivityRuntime({
  appStateDirectory: appStateDirectoryPath,
  logger: consoleLogger,
  runtimeExecutable: process.execPath
})
const {
  getRuntimeAvailability: getTerminalRuntimeAvailability,
  initialize: initializeRunRuntime,
  launchTerminal,
  lifecycle: runLifecycleService,
  openTerminalServiceEndpoint,
  openTerminalLink,
  retryInitialize: retryTerminalRuntime,
  sessions: terminalSessionService,
  terminalRuns,
  managedServices: terminalManagedServices,
  workflow: terminalWorkflowService,
  workspaceRuns
} = createRunRuntime({
  appStateDirectory: appStateDirectoryPath,
  launchEnvironmentPreparation: agentActivityRuntime.launchEnvironmentPreparation,
  launchPlans: new BlockGraphTerminalLaunchPlanAdapter(getTerminalLaunchPlanUseCase),
  resolveManagedServiceOwner,
  resolveTerminalProviderLaunchTarget: async () => {
    const target = await terminalProviderRuntimeImage.resolveLaunchTarget()
    void terminalProviderRuntimeImage.pruneUnusedImages().catch(logProviderRuntimeImagePruneError)
    return target
  },
  scopeValidation: createRunRuntimeScopeValidation(
    getProjectRegistryRepository(),
    projectRepository
  ),
  terminalSessionLifecycleObserver: agentActivityRuntime.terminalSessionLifecycleObserver,
  workflowPlans: new BlockGraphTerminalWorkflowPlanAdapter(buildTerminalWorkflowPlanUseCase)
})
agentActivityRuntime.bindTerminalSessions(terminalSessionService)
const deleteBlockUseCase = new DeleteBlockUseCase(graphRepository, terminalRuns)
const deleteTerminalScopeUseCase = new DeleteTerminalScopeUseCase(graphRepository, terminalRuns)
const defaultAgentProviderId = 'codex'
const agentProviderRegistry = new AgentProviderRegistry(createBuiltinAgentProviderContributions())
const agentProviderPreferencesRepository = new FileSystemAgentProviderPreferencesRepository(
  join(appStateDirectoryPath, 'agent-provider-preferences.json')
)
const getAgentProviderPreferencesUseCase = new GetAgentProviderPreferencesUseCase(
  agentProviderPreferencesRepository
)
const updateAgentProviderPreferencesUseCase = new UpdateAgentProviderPreferencesUseCase(
  agentProviderPreferencesRepository,
  agentProviderRegistry,
  (categories) => agentSessionService.updateMcpCategories(categories)
)
const agentProviderAvailability = new AgentProviderAvailabilityService(
  agentProviderRegistry,
  new NodeAgentProviderShellPathHydrator({ platform: process.platform })
)
const discoverCreatableAgentProvidersUseCase = new DiscoverCreatableAgentProvidersUseCase(
  agentProviderAvailability
)
const inspectAgentProviderUseCase = new InspectAgentProviderUseCase(agentProviderAvailability)
const listAgentProvidersUseCase = new ListAgentProvidersUseCase(agentProviderRegistry)
const agentAuditRepository = new FileSystemAgentAuditRepository(
  join(appStateDirectoryPath, 'agent-audit.jsonl')
)
const agentSessionRepository = new FileSystemAgentSessionRepository(
  join(appStateDirectoryPath, 'agent-sessions.json'),
  agentProviderRegistry
)
const projectWorkspaceTransactions = new ProjectWorkspaceTransactionCoordinator()
const agentWorkspaceCreationScope = new AgentWorkspaceCreationScopeAdapter(
  new ValidateProjectWorkspaceScopeUseCase(projectRepository, getProjectRegistryRepository()),
  projectWorkspaceTransactions
)
const {
  collaborationTools,
  messageMailbox,
  peerCreationRegistry,
  createWorkspaceAgentUseCase,
  listWorkspaceAgentsUseCase,
  renameWorkspaceAgentUseCase,
  updateWorkspaceAgentLayoutUseCase
} = createAgentWorkspaceRuntime(
  agentSessionRepository,
  agentProviderRegistry,
  agentProviderAvailability,
  agentWorkspaceCreationScope,
  agentProviderPreferencesRepository,
  agentSessionRepository
)
const agentBlockGraphToolAdapter = new BlockGraphAgentToolAdapter({
  readCanvasBlockStates: (scope) => terminalSessionService.readCanvasBlockStates(scope),
  arrangeTerminalLayout: (command) => arrangeTerminalLayoutUseCase.execute(command),
  buildTerminalWorkflowPlan: (query) => buildTerminalWorkflowPlanUseCase.execute(query),
  connectTerminalBlocks: (command) => connectTerminalBlocksUseCase.execute(command),
  createTerminalBlock: (command) => createTerminalBlockUseCase.execute(command),
  createTerminalGroup: (command) => createTerminalGroupUseCase.execute(command),
  createTerminalWorkflow: (command) => createTerminalWorkflowUseCase.execute(command),
  deleteBlock: (command) => deleteBlockUseCase.execute(command),
  dissolveTerminalGroup: (command) => dissolveTerminalGroupUseCase.execute(command),
  disconnectTerminalBlocks: (command) => disconnectTerminalBlocksUseCase.execute(command),
  getDefaultGraph: getDefaultGraphForAgent,
  moveBlock: (command) => moveBlockUseCase.execute(command),
  moveTerminalGroup: (command) => moveTerminalGroupUseCase.execute(command),
  moveTerminalWorkflowToGroup: (command) => moveTerminalWorkflowToGroupUseCase.execute(command),
  resizeTerminalBlock: (command) => resizeTerminalBlockUseCase.execute(command),
  setTerminalGroupCollapsed: (command) => setTerminalGroupCollapsedUseCase.execute(command),
  updateTerminalBlockMetadata: (command) => updateTerminalBlockMetadataUseCase.execute(command),
  updateTerminalExecutionConfig: (command) => updateTerminalExecutionConfigUseCase.execute(command),
  updateTerminalGroupMetadata: (command) => updateTerminalGroupMetadataUseCase.execute(command)
})
const executeAgentToolUseCase = new ExecuteAgentToolUseCase(
  agentBlockGraphToolAdapter,
  agentAuditRepository,
  agentSessionRepository,
  collaborationTools
)
const agentSessionService = createAgentSessionRuntime({
  terminalSessions: terminalSessionService,
  tools: executeAgentToolUseCase,
  repository: agentSessionRepository,
  providers: agentProviderRegistry,
  defaultProviderId: defaultAgentProviderId,
  scopeValidation: createAgentRuntimeScopeValidation(
    agentSessionRepository,
    getProjectRegistryRepository(),
    projectRepository
  ),
  availability: agentProviderAvailability,
  preferences: agentProviderPreferencesRepository,
  activity: agentActivityRuntime.registry,
  mailbox: messageMailbox
})
const workspaceAgentLifecycleAdapter = createAgentLifecycle(agentSessionService)
const {
  createBranchWorkspaceUseCase,
  createOrOpenProjectUseCase,
  projectIpcHandlers,
  rememberProjectUseCase,
  selectCurrentProjectUseCase,
  registryTransactions
} = createProjectLifecycleUseCases({
  agentLifecycle: workspaceAgentLifecycleAdapter,
  runLifecycle: workspaceRuns,
  branchDirectories: branchWorkspaceDirectoryResolver,
  gitWorkspace: gitWorkspaceAdapter,
  projectRegistry: getProjectRegistryRepository(),
  projects: projectRepository,
  workspaceTransactions: projectWorkspaceTransactions
})
const workspaceInitialization = createWorkspaceInitializationRuntime({
  appStateDirectory: appStateDirectoryPath,
  projects: projectRepository,
  registry: getProjectRegistryRepository(),
  git: gitWorkspaceAdapter,
  directories: branchWorkspaceDirectoryResolver,
  transactions: projectWorkspaceTransactions,
  createWorkspace: (command, onCreated) => createBranchWorkspaceUseCase.execute(command, onCreated),
  templates: blockTemplateRepository,
  graphs: getDefaultGraphUseCase,
  instantiate: blockTemplates.instantiate,
  agents: listWorkspaceAgentsUseCase,
  createAgent: createWorkspaceAgentUseCase,
  workflow: terminalWorkflowService
})
const updateWorkspaceAgentMcpCapabilityUseCase = new UpdateWorkspaceAgentMcpCapabilityUseCase(
  agentSessionRepository,
  agentSessionService,
  agentProviderRegistry
)
const removeWorkspaceAgentUseCase = new RemoveWorkspaceAgentUseCase(
  agentSessionRepository,
  agentSessionService
)
const isAgentAutostartDisabledForTest = process.env.CLEANCODE_TEST_DISABLE_AGENT_AUTOSTART === '1'
const electronWindowPolicy = resolveElectronWindowPolicy({
  backgroundE2eMarker: process.env.CLEANCODE_TEST_BACKGROUND_E2E
})
const quitConfirmation = configureQuitConfirmation({ app, ipcMain, logger: consoleLogger })
registerDesktopWindowIpc({
  ipcMain,
  logger: consoleLogger,
  resolveWindow: (event) => BrowserWindow.fromWebContents((event as IpcMainInvokeEvent).sender)
})
registerProjectIpcHandlers({
  ...projectIpcHandlers,
  ...workspaceInitialization.wrapLifecycle(projectIpcHandlers),
  inferProjectName,
  ipcMain,
  loadRememberedWorkbenches,
  loadWorkbench,
  logger: consoleLogger,
  rememberProject,
  selectCurrentProject,
  selectProjectDirectory
})

registerProjectIssuesRuntime({
  projects: projectRepository,
  registry: getProjectRegistryRepository(),
  transactions: projectWorkspaceTransactions,
  preparation: workspaceInitialization.preparation,
  loadWorkbench,
  ipcMain,
  logger: consoleLogger
})

registerBlockGraphIpcHandlers({
  addQuickExecutionTarget: (command) => addQuickExecutionTargetUseCase.execute(command),
  bindQuickExecutionSlot: (command) => bindQuickExecutionSlotUseCase.execute(command),
  clearQuickExecutionSlot: (command) => clearQuickExecutionSlotUseCase.execute(command),
  reorderQuickExecutionSlots: (command) => reorderQuickExecutionSlotsUseCase.execute(command),
  createTerminalBlock: (command) => createTerminalBlockUseCase.execute(command),
  createTerminalGroup: (command) => createTerminalGroupUseCase.execute(command),
  connectTerminalBlocks: (command) => connectTerminalBlocksUseCase.execute(command),
  deleteBlock: (command) => deleteBlockUseCase.execute(command),
  deleteTerminalScope: (command) => deleteTerminalScopeUseCase.execute(command),
  dissolveTerminalGroup: (command) => dissolveTerminalGroupUseCase.execute(command),
  disconnectTerminalBlocks: (command) => disconnectTerminalBlocksUseCase.execute(command),
  ipcMain,
  logger: consoleLogger,
  moveBlock: (command) => moveBlockUseCase.execute(command),
  moveTerminalGroup: (command) => moveTerminalGroupUseCase.execute(command),
  moveTerminalWorkflowToGroup: (command) => moveTerminalWorkflowToGroupUseCase.execute(command),
  resizeTerminalBlock: (command) => resizeTerminalBlockUseCase.execute(command),
  setTerminalGroupCollapsed: (command) => setTerminalGroupCollapsedUseCase.execute(command),
  updateGraphViewport: (command) => updateGraphViewportUseCase.execute(command),
  updateTerminalGroupMetadata: (command) => updateTerminalGroupMetadataUseCase.execute(command),
  updateTerminalBlockMetadata: (command) => updateTerminalBlockMetadataUseCase.execute(command),
  updateTerminalDefinition: (command) => updateTerminalDefinitionUseCase.execute(command),
  updateTerminalExecutionConfig: (command) => updateTerminalExecutionConfigUseCase.execute(command)
})

blockTemplates.register(ipcMain, consoleLogger)
const todoRepository = registerProjectTodos(appStateDirectoryPath, ipcMain, consoleLogger)
workspaceInitialization.register(ipcMain, consoleLogger)
canvasArrangementRuntime.registerIpcHandlers(ipcMain, consoleLogger)
const terminalViewLifecycle = registerTerminalIpcHandlers({
  attachTerminalView: (command) => terminalSessionService.attachView(command),
  detachTerminalView: (command) => terminalSessionService.detachView(command),
  getTerminalRuntimeAvailability,
  interruptTerminal: (sessionId) => terminalSessionService.interrupt(sessionId),
  ipcMain,
  launchTerminal: (command) => launchTerminal.execute(command),
  listTerminalSessions: (sessionIds) => terminalSessionService.listSessions(sessionIds),
  listRecoveredTerminalSessions: () => terminalSessionService.listAllSessions(),
  listRecoveredTerminalServiceEndpoints: () => terminalManagedServices.listActive(),
  listTerminalWorkingDirectories: (sessionIds) =>
    terminalSessionService.listWorkingDirectories(sessionIds),
  logger: consoleLogger,
  openTerminalServiceEndpoint: (command) => openTerminalServiceEndpoint.execute(command),
  openTerminalLink: (command) => openTerminalLink.execute(command),
  resolveManagedServiceOwner,
  resizeTerminal: (sessionId, columns, rows) =>
    terminalSessionService.resize(sessionId, columns, rows),
  retryTerminalRuntime,
  startTerminal: (command) => terminalSessionService.start(command),
  setTerminalRetention: (sessionId, retentionPolicy) =>
    terminalSessionService.setRetentionPolicy(sessionId, retentionPolicy),
  terminateTerminal: (sessionId) => terminalSessionService.terminate(sessionId),
  updateTerminalScrollback: (rows) => terminalSessionService.updateTerminalScrollback(rows),
  writeTerminal: (sessionId, input) => terminalSessionService.write(sessionId, input)
})

registerTerminalWorkflowIpcHandlers({
  ipcMain,
  logger: consoleLogger,
  workflowService: terminalWorkflowService
})

const disposeAgentPeerRequests = registerAgentIpcHandlers({
  peerCreationRegistry,
  approveAgentTool: (approvalId) => agentSessionService.approveTool({ approvalId }),
  attachAgentSession: (command) =>
    isAgentAutostartDisabledForTest
      ? Promise.resolve(
          createDisabledAgentSessionSnapshot({
            ...command,
            providerId: command.providerId ?? defaultAgentProviderId
          })
        )
      : agentSessionService.attach(command),
  createWorkspaceAgent: (command) => createWorkspaceAgentUseCase.execute(command),
  discoverCreatableAgentProviders: (options) =>
    discoverCreatableAgentProvidersUseCase.execute(options),
  disposeAgentWorkspaceSession: (command) =>
    isAgentAutostartDisabledForTest
      ? Promise.resolve()
      : disposeRuntime(() => agentSessionService.disposeSession(command)),
  disposeProjectAgentSessions: (projectDirectory) =>
    isAgentAutostartDisabledForTest
      ? Promise.resolve()
      : disposeRuntime(() => agentSessionService.disposeProject(projectDirectory)),
  getAgentProviderPreferences: () => getAgentProviderPreferencesUseCase.execute(),
  inspectAgentProvider: (providerId) => inspectAgentProviderUseCase.execute(providerId),
  listAgentActivities: () => agentActivityRuntime.list(),
  listAgentProviders: () => listAgentProvidersUseCase.execute(),
  ipcMain,
  logger: consoleLogger,
  rejectAgentTool: (approvalId) => agentSessionService.rejectTool({ approvalId }),
  replayAgentToolApprovals: (command) => agentSessionService.replayToolApprovals(command),
  removeWorkspaceAgent: (command) => removeWorkspaceAgentUseCase.execute(command),
  renameWorkspaceAgent: (command) => renameWorkspaceAgentUseCase.execute(command),
  updateAgentSessionMetadata: (command) =>
    isAgentAutostartDisabledForTest ? false : agentSessionService.updateMetadata(command),
  resizeAgentSession: (sessionId, columns, rows) => {
    if (!isAgentAutostartDisabledForTest) {
      agentSessionService.resize({ columns, rows, sessionId })
    }
  },
  writeAgentSession: (command) => {
    if (!isAgentAutostartDisabledForTest) {
      agentSessionService.write(command)
    }
  },
  updateWorkspaceAgentLayout: (command) => updateWorkspaceAgentLayoutUseCase.execute(command),
  updateWorkspaceAgentMcpCapability: (command) =>
    updateWorkspaceAgentMcpCapabilityUseCase.execute(command),
  updateAgentProviderPreferences: (command) =>
    updateAgentProviderPreferencesUseCase.execute(command)
})

async function selectProjectDirectory(): Promise<string | null> {
  if (process.env.CLEANCODE_TEST_PROJECT_DIRECTORY) {
    return process.env.CLEANCODE_TEST_PROJECT_DIRECTORY
  }

  const registry = await new ListRememberedProjectsUseCase(getProjectRegistryRepository()).execute()

  return openProjectDirectoryPicker({
    defaultDirectory: registry.projectPickerDirectory ?? null,
    isDirectory: async (directory) => {
      try {
        return (await stat(directory)).isDirectory()
      } catch {
        return false
      }
    },
    showOpenDialog: (options) => dialog.showOpenDialog(options)
  })
}

async function loadWorkbench(project: ProjectSnapshot): Promise<WorkbenchSnapshot> {
  const currentWorkspace = project.workspaces.find((workspace) => workspace.isCurrent)
  if (!currentWorkspace) {
    throw createProjectError(
      'PROJECT_HAS_NO_CURRENT_WORKSPACE',
      'Project has no current branch workspace.'
    )
  }
  const graph = await getDefaultGraphUseCase.execute({
    projectId: project.id,
    projectDirectory: project.directory,
    workspaceId: currentWorkspace.workspaceId
  })
  const agents = await listWorkspaceAgentsUseCase.execute({
    projectId: project.id,
    workspaceId: currentWorkspace.workspaceId
  })
  const canvasArrangement = await canvasArrangementRuntime.loadWorkspace({
    agents,
    graph,
    projectDirectory: project.directory,
    projectId: project.id,
    workspaceId: currentWorkspace.workspaceId
  })
  const { branches: gitBranches, worktrees: gitWorktrees } =
    await listGitBranchNavigationUseCase.execute({
      projectDirectory: project.directory
    })
  return {
    agents,
    canvasArrangement,
    project,
    gitBranches,
    ...(gitWorktrees ? { gitWorktrees } : {}),
    graph,
    initialization: await workspaceInitialization.load(project)
  }
}

async function getDefaultGraphForAgent(command: {
  readonly projectDirectory: string
  readonly workspaceId: string
}): Promise<BlockGraphSnapshot> {
  const project = await findProjectByDirectoryUseCase.execute({
    directory: command.projectDirectory
  })

  return getDefaultGraphUseCase.execute({
    ...command,
    projectId: project?.id ?? command.projectDirectory
  })
}

async function rememberProject(directory: string): Promise<void> {
  await rememberProjectUseCase.execute({
    directory,
    projectPickerDirectory: resolveProjectPickerDirectory(directory)
  })
}

async function selectCurrentProject(directory: string | null): Promise<void> {
  await selectCurrentProjectUseCase.execute({ directory })
}

async function loadRememberedWorkbenches(): Promise<WorkbenchSnapshot[]> {
  return loadRememberedWorkbenchList({
    projects: projectRepository,
    registry: getProjectRegistryRepository(),
    registryTransactions,
    loadWorkbench,
    openProject: createOrOpenProjectUseCase
  })
}

if (isPrimaryAppInstance) {
  void app.whenReady().then(async () => {
    try {
      await initializeRunRuntime()
    } catch (error) {
      consoleLogger.error({
        scope: 'run.terminal-provider',
        operation: 'initializeRuntime',
        outcome: 'failure',
        error: { message: error instanceof Error ? error.message : String(error) }
      })
    }
    agentActivityRuntime.initializeFailOpen()
    await configureApplicationUpdates({
      prepareRestart: () => applicationQuitLifecycle.prepareUpdate(),
      restartAfterFailedInstall: (executable) =>
        applicationQuitLifecycle.recoverFailedUpdate(executable)
    })
    const appIconPath = resolveAppIconPath({
      fileExists: existsSync,
      isDevelopment: Boolean(process.env.ELECTRON_RENDERER_URL),
      mainDirectory: mainModuleDirectory,
      projectDirectory: process.cwd()
    })

    if (process.platform === 'darwin' && appIconPath) {
      app.dock?.setIcon(appIconPath)
    }

    createMainWindow({
      applicationQuitConfirmation: quitConfirmation,
      appIconPath,
      policy: electronWindowPolicy
    })

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow({
          applicationQuitConfirmation: quitConfirmation,
          appIconPath,
          policy: electronWindowPolicy
        })
      }
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

const applicationRuntimeShutdown = createApplicationRuntimeShutdownCoordinator({
  completeAgentSessions: () =>
    agentSessionService.completeApplicationShutdown().finally(() => agentActivityRuntime.dispose()),
  completeTerminalWorkflows: () => terminalWorkflowService.completeApplicationShutdown(),
  disposeRunLifecycle: () => runLifecycleService.prepareApplicationShutdown(),
  disposeTerminalSessions: () => terminalSessionService.prepareApplicationShutdown(),
  disposeTerminalViews: () => terminalViewLifecycle.prepareApplicationShutdown(),
  logger: consoleLogger,
  prepareAgentSessions: () => {
    disposeAgentPeerRequests()
    return agentSessionService.prepareApplicationShutdown()
  },
  prepareTerminalWorkflows: () => terminalWorkflowService.prepareApplicationShutdown()
})

const applicationQuitLifecycle = bindApplicationQuitLifecycle({
  app,
  relaunchExecutable: process.platform === 'linux' ? process.env.APPIMAGE : undefined,
  shutdown: async () => {
    await applicationRuntimeShutdown.dispose()
    await todoRepository.drain()
  }
})
