import '@xyflow/react/dist/style.css'
import '@xterm/xterm/css/xterm.css'
import './AppShell.css'
import type { Edge, ReactFlowInstance } from '@xyflow/react'
import { useMemo, useRef, useState } from 'react'
import type { TerminalBlockSnapshot } from '../../../contexts/block-graph/application/dto/BlockGraphSnapshot'
import * as derived from './appShellDerived'
import { useProjectWorkspaceLifecycle } from '../coordinators/useProjectWorkspaceLifecycle'
import { useTerminalGroupActions } from '../coordinators/useTerminalGroupActions'
import { useWorkbenchNodeDragging } from '../coordinators/useWorkbenchNodeDragging'
import { useTerminalGroupSelectionMode } from '../../../contexts/block-graph/presentation/view-models/useTerminalGroupSelectionMode'
import { useTerminalBlockResizeAction } from '../context-adapters/block-graph/useTerminalBlockResizeAction'
import { useInitialWorkbenchLoad } from './lifecycle/useInitialWorkbenchLoad'
import { useMinimapNodeFocus } from '../workbench/minimap/useMinimapNodeFocus'
import { useProjectGitStateSynchronization } from '../context-adapters/project/useProjectGitStateSynchronization'
import { useProjectActions } from '../coordinators/useProjectActions'
import { useTerminalWorkspaceSynchronization } from '../coordinators/useTerminalWorkspaceSynchronization'
import { useTerminalMinimapAppearance } from '../workbench/minimap/useTerminalMinimapAppearance'
import { useTerminalSessions } from '../coordinators/useTerminalSessions'
import { useTerminalServiceActions } from '../coordinators/useTerminalServiceActions'
import { useTerminalWorkflow } from '../coordinators/useTerminalWorkflow'
import { useCurrentGraphState } from '../context-adapters/block-graph/useCurrentGraphState'
import { useWorkbenchFlowNodes } from '../coordinators/useWorkbenchFlowNodes'
import { useWorkbenchGraphIndex } from '../context-adapters/block-graph/useWorkbenchGraphIndex'
import { useWorkbenchSelectionFields } from '../workbench/nodes/workbenchSelectionState'
import { useWorkbenchNodeSelection } from '../workbench/nodes/useWorkbenchNodeSelection'
import { useWorkspaceAgentActions } from '../coordinators/useWorkspaceAgentActions'
import { useAgentToolApprovals } from '../coordinators/useAgentToolApprovals'
import type { WorkbenchFlowNode } from '../types/workbenchFlowNode'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'
import { useI18n } from '../../i18n/useI18n'
import { WorkbenchCanvas } from '../workbench/WorkbenchCanvas'
import { createWorkbenchNodeLayoutCommitQueue } from '../workbench/nodes/workbenchNodeLayoutCommitQueue'
import { workbenchNodeTypes } from '../workbench/nodes/workbenchNodeTypes'
import { ignoreAppNotifications } from '../../shared/notifications/appNotifications'
import * as shortcuts from '../app-features/shortcuts/applicationShortcuts'
import { createApplicationShortcutTooltipLabels } from '../app-features/shortcuts/applicationShortcutTooltips'
import { useApplicationShortcutPreference } from '../app-features/shortcuts/useApplicationShortcutPreference'
import { useApplicationShortcuts } from '../app-features/shortcuts/useApplicationShortcuts'
import { useApplicationShortcutNavigation } from '../app-features/shortcuts/useApplicationShortcutNavigation'
import { useAppShellShortcutActions } from '../app-features/shortcuts/useAppShellShortcutActions'
import { useWindowFullScreenState } from './lifecycle/useWindowFullScreenState'
import { useTerminalRuntimePreference } from '../../../contexts/run/presentation/view-models/useTerminalRuntimePreference'
import { useTerminalWorkflowBuildPreference } from '../app-features/settings/useTerminalWorkflowBuildPreference'
import { useCanvasVisualNoisePreference } from '../app-features/settings/useCanvasVisualNoisePreference'
import { useCanvasNodeFocusPreference } from '../app-features/settings/useCanvasNodeFocusPreference'
import { useCanvasBlankClickZoomPreference } from '../app-features/settings/useCanvasBlankClickZoomPreference'
import { useTerminalRuntimeAvailability } from '../../../contexts/run/presentation/view-models/useTerminalRuntimeAvailability'
import { useWorkspaceNodeStore } from '../workbench/nodes/workbenchNodeStore'
import { useAgentCreationProviders } from '../../../contexts/agent/presentation/view-models/useAgentCreationProviders'
import { useApplicationSettingsNavigation } from '../app-features/settings/useApplicationSettingsNavigation'
import { useWorkbenchNodeCreationActions } from '../workbench/creation/useWorkbenchNodeCreationActions'
import { useBlockTemplateActions } from '../coordinators/useBlockTemplateActions'
import { AppShellSettings } from '../app-features/settings/AppShellSettings'
import { WorkspaceTerminalHandoff } from './WorkspaceTerminalHandoff'
import { AppShellProviders } from './AppShellProviders'
import { useQuickExecutionActions } from '../coordinators/useQuickExecutionActions'
import { useAppShellBlockActions } from '../coordinators/useAppShellBlockActions'
import { useTerminalLaunchCommandRequest } from '../workbench/nodes/terminal/useTerminalLaunchCommandRequest'
import { useAppShellNodeDragActions } from '../coordinators/useAppShellNodeDragActions'
import { useCanvasViewportActions } from '../workbench/viewport/useCanvasViewportActions'
import { useCanvasSelectionViewport } from '../workbench/viewport/useCanvasSelectionViewport'
import { AppShellProjectArea } from './project-sidebar/AppShellProjectArea'
import { ignoreAgentActivityNavigationHandled, type AppShellProps } from './appShellTypes'
import { useAgentActivityNotificationNavigation } from '../coordinators/useAgentActivityNotificationNavigation'
import { useProjectSidebarVisibility } from './project-sidebar/useProjectSidebarVisibility'
import { useProjectSidebarMotion } from './project-sidebar/useProjectSidebarMotion'
import { projectSidebarExpandedWidth } from './project-sidebar/projectSidebarMotion'
import { useAppShellCanvasArrangement } from '../coordinators/useAppShellCanvasArrangement'
import {
  useAppShellGraphViewportUpdate,
  useSingleTerminalBlockSelectionBridge,
  useWorkbenchListUpdates
} from '../coordinators/useAppShellWorkbenchStateAdapters'
export function AppShell({
  agentActivityNavigationRequest = null,
  notifications = ignoreAppNotifications,
  onAgentActivityNavigate,
  onAgentActivityNavigationHandled = ignoreAgentActivityNavigationHandled
}: AppShellProps = {}) {
  const isDesktopRuntime = Boolean(window.cleancode)
  const { t } = useI18n()
  const [workbenches, setWorkbenches] = useState<WorkbenchSnapshot[]>([])
  const [currentWorkbench, setCurrentWorkbench] = useState<WorkbenchSnapshot | null>(null)
  const nodeStore = useWorkspaceNodeStore(currentWorkbench?.graph)
  const {
    selectedTerminalBlockIds,
    selectedTerminalGroupId,
    selectedAgentId,
    selectedWorkbenchNodeId,
    setSelectedTerminalBlockIds,
    setSelectedTerminalGroupId,
    setSelectedAgentId
  } = useWorkbenchSelectionFields(nodeStore.selection)
  const [hoveredTerminalBlockId, setHoveredTerminalBlockId] = useState<string | null>(null)
  const applicationSettings = useApplicationSettingsNavigation()
  const {
    isProjectSidebarCollapsed,
    projectSidebarToggleRef,
    revealProjectSidebar,
    toggleProjectSidebar
  } = useProjectSidebarVisibility()
  const [shortcutPlatform] = useState(shortcuts.resolveShortcutPlatform)
  const isWindowFullScreen = useWindowFullScreenState()
  const terminalRuntimeAvailability = useTerminalRuntimeAvailability(notifications)
  const { bindings, changeBinding, resetAllBindings } =
    useApplicationShortcutPreference(shortcutPlatform)
  const agentCreation = useAgentCreationProviders()
  const shortcutTooltips = useMemo(
    () => createApplicationShortcutTooltipLabels(bindings, shortcutPlatform, t),
    [bindings, shortcutPlatform, t]
  )
  const [layoutCommitQueue] = useState(createWorkbenchNodeLayoutCommitQueue)
  const reactFlowInstanceRef = useRef<ReactFlowInstance<WorkbenchFlowNode, Edge> | null>(null)
  const canvasSizeRef = useRef({ width: 0, height: 0 })
  const { currentWorkspace, graph, terminalBlocksById, terminalGroupsById } =
    useWorkbenchGraphIndex(currentWorkbench)
  const currentTerminalBlockIds = useMemo(() => graph?.blocks.map((block) => block.id), [graph])
  const setSelectedTerminalBlockId = useSingleTerminalBlockSelectionBridge(
    setSelectedTerminalBlockIds,
    setSelectedTerminalGroupId
  )
  const {
    beginTerminalGroupSelection,
    cancelTerminalGroupSelection,
    editingTerminalGroupId,
    isTerminalGroupSelectionMode,
    selectTerminalBlock,
    selectTerminalGroup
  } = useTerminalGroupSelectionMode({
    graph,
    selectedTerminalBlockIds,
    setSelectedTerminalBlockIds,
    setSelectedTerminalGroupId
  })
  const initialWorkbenchLoad = useInitialWorkbenchLoad({ setCurrentWorkbench, setWorkbenches })
  const {
    cancelPendingWorkbenchInputFocus,
    focusAgentConsole,
    focusCreatedTerminalBlock,
    focusTerminalBlock,
    focusWorkbenchNode
  } = useMinimapNodeFocus({
    terminalBlocksById,
    terminalGroupsById,
    reactFlowInstanceRef,
    setSelectedAgentId,
    setHoveredTerminalBlockId,
    setSelectedTerminalBlockId,
    setSelectedTerminalBlockIds,
    setSelectedTerminalGroupId
  })
  const activateWorkbenchNodeInputFromShortcut = derived.createNodeInputActivator(
    cancelPendingWorkbenchInputFocus
  )
  const { launchCommandEditRequest, requestTerminalLaunchCommand } =
    useTerminalLaunchCommandRequest({
      currentWorkspace,
      focusTerminalBlock
    })
  const {
    dismissPortConflict,
    findTerminalBlockIdForSession,
    forgetWorkspaceTerminalStates,
    interruptTerminal,
    moveTerminalSessionToWorkspace,
    quickLaunchTerminal,
    reconcileStaleTerminalView,
    resizeTerminal,
    restartTerminal,
    runningSessionIds,
    startTerminal,
    terminalStateProjection,
    terminalSurfaceRegistry,
    terminalZoomRasterCoordinator: terminalRendering,
    terminateTerminalSession,
    toggleTerminalRetention,
    terminateWorkbenchTerminalSessions,
    writeTerminal,
    writeTerminalImmediately
  } = useTerminalSessions({
    currentProject: currentWorkbench?.project,
    currentWorkspace,
    currentTerminalBlockIds,
    focusTerminalBlock,
    notify: notifications.notify,
    runtimeAvailability: terminalRuntimeAvailability
  })
  const projectSidebarMotion = useProjectSidebarMotion(isProjectSidebarCollapsed, terminalRendering)
  const { changeTerminalScrollback, terminalScrollbackRows } =
    useTerminalRuntimePreference(terminalSurfaceRegistry)
  const { changeTerminalWorkflowBuildMode, terminalWorkflowBuildMode } =
    useTerminalWorkflowBuildPreference()
  const { changeReduceVisualNoise, reduceVisualNoise } = useCanvasVisualNoisePreference()
  const { nodeFocusMode, changeNodeFocusMode } = useCanvasNodeFocusPreference()
  const { zoomOnBlankClick, changeZoomOnBlankClick } = useCanvasBlankClickZoomPreference()
  const minimapAppearance = useTerminalMinimapAppearance({
    terminalStates: terminalStateProjection.states,
    selectedTerminalBlockId: selectedTerminalBlockIds[0] ?? null,
    hoveredTerminalBlockId
  })
  const { rememberWorkbench, replaceWorkbench } = useWorkbenchListUpdates(
    setCurrentWorkbench,
    setWorkbenches
  )
  const setCurrentGraph = useCurrentGraphState({
    currentWorkbench,
    setCurrentWorkbench,
    setWorkbenches,
    setSelectedTerminalBlockIds,
    setSelectedTerminalGroupId,
    setHoveredTerminalBlockId
  })
  const { createTerminalBlock, nodeCreationCoordinator, reserveWorkbenchNodeCreation } =
    useWorkbenchNodeCreationActions({
      currentWorkbench,
      currentWorkspace,
      focusCreatedTerminalBlock,
      nodeStore,
      reactFlowInstanceRef,
      setCurrentGraph
    })
  const agentActions = useWorkspaceAgentActions({
    currentWorkbench,
    currentWorkspace,
    defaultProviderId: agentCreation.effectiveAgentProviderId,
    layoutCommitQueue,
    nodeCreationCoordinator,
    notify: notifications.notify,
    onConfigureAgentProviders: applicationSettings.openAgents,
    onWorkspaceAgentCreated: focusAgentConsole,
    reserveWorkbenchNodeCreation,
    setCurrentWorkbench,
    setSelectedAgentId,
    setWorkbenches
  })
  const canvasArrangement = useAppShellCanvasArrangement({
    currentWorkbench,
    currentWorkspace,
    moveWorkspaceAgent: agentActions.moveWorkspaceAgent,
    notify: notifications.notify,
    setCurrentGraph,
    setCurrentWorkbench,
    setWorkbenches
  })
  useProjectGitStateSynchronization({ currentWorkbench, replaceWorkbench })
  useTerminalWorkspaceSynchronization({
    currentWorkbench,
    findTerminalBlockIdForSession,
    moveTerminalSessionToWorkspace,
    replaceWorkbench,
    runningSessionIds
  })
  const agentToolApprovals = useAgentToolApprovals({
    graph,
    projectDirectory: currentWorkbench?.project.directory ?? null,
    reactFlowInstanceRef,
    setCurrentGraph,
    workspaceId: currentWorkspace?.workspaceId ?? null
  })
  const terminalWorkflow = useTerminalWorkflow({
    currentWorkbench,
    currentWorkspace,
    focusWorkbenchNode,
    notifications,
    setCurrentGraph
  })
  const { start: startWorkflow, startTerminalCombination, stop: stopWorkflow } = terminalWorkflow
  const quickExecution = useQuickExecutionActions({
    currentWorkbench,
    currentWorkspace,
    notifications,
    quickLaunchTerminal,
    reactFlowInstanceRef,
    requestTerminalLaunchCommand,
    setCurrentGraph,
    startScope: terminalWorkflow.startScope,
    startTerminalCombination
  })
  const {
    copyServiceEndpoint,
    locateManagedServiceOwner,
    openServiceEndpoint,
    updateTerminalDefinition
  } = useTerminalServiceActions({
    currentWorkbench,
    currentWorkspace,
    focusTerminalBlock,
    rememberWorkbench,
    setCurrentGraph,
    workbenches
  })
  const { addProject, isReorderingProject, removeProject, reorderProject } = useProjectActions({
    notifications,
    rememberWorkbench,
    setCurrentWorkbench,
    setHoveredTerminalBlockId,
    setSelectedTerminalBlockIds,
    setSelectedTerminalGroupId,
    setWorkbenches,
    terminateWorkbenchTerminalSessions
  })
  const blockActions = useAppShellBlockActions({
    setSelectedTerminalGroupId: (id) => {
      if (id) selectTerminalGroup(id)
    },
    currentWorkbench,
    currentWorkspace,
    notifications,
    setCurrentGraph,
    terminateTerminalSession
  })
  const {
    clearTerminalGroupDropPreview,
    previewTerminalGroupDrop,
    cancelNodeDrag,
    cancelLayoutFocus,
    onAgentGraphUpdated,
    onNodeDragStart,
    onNodeDragStop,
    protectedLayoutNodeIds,
    terminalWorkflowBuildPresentation
  } = useWorkbenchNodeDragging({
    currentWorkbench,
    currentWorkspace,
    graph,
    layoutCommitQueue,
    moveWorkspaceAgent: agentActions.moveWorkspaceAgent,
    nodeStore,
    onCancelLayoutFocus: cancelPendingWorkbenchInputFocus,
    reactFlowInstanceRef,
    setCurrentGraph,
    terminalWorkflowBuildMode
  })
  const { branchWorkspaceActions, workspaceInitialization, updateIssueRepository, handoffRef } =
    useProjectWorkspaceLifecycle({
      prepareWorkspaceReturn: terminalSurfaceRegistry.prepareWorkspaceReturn,
      currentWorkbench,
      notifications,
      replaceWorkbench,
      setHoveredTerminalBlockId,
      setSelectedTerminalBlockId,
      forgetWorkspaceTerminalStates,
      nodeStore,
      protectedNodeIds: protectedLayoutNodeIds,
      reactFlowInstanceRef,
      setCurrentWorkbench,
      setWorkbenches
    })
  const cancelAllLayoutFocus = () => {
    cancelLayoutFocus()
    workspaceInitialization.cancelFocus()
  }
  const selectionViewport = useCanvasSelectionViewport({
    zoomOnBlankClick,
    nodeFocusMode,
    canvasSizeRef,
    onUserAction: cancelAllLayoutFocus,
    reactFlowInstanceRef
  })
  const workbenchNodeSelection = useWorkbenchNodeSelection({
    focusSelectedWorkbenchNode: selectionViewport.focusSelectedWorkbenchNode,
    isTerminalGroupSelectionMode,
    returnToGlobalCanvasView: selectionViewport.returnToGlobalCanvasView,
    nodeStore
  })
  const shortcutNavigation = useApplicationShortcutNavigation({
    nodeFocusMode,
    activateWorkbenchNodeInput: activateWorkbenchNodeInputFromShortcut,
    canvasSizeRef,
    currentWorkbench,
    getNodes: nodeStore.getNodes,
    onSelectWorkspace: branchWorkspaceActions.selectWorkspace,
    reactFlowInstanceRef,
    revealProjectSidebar,
    selectedNodeId: selectedWorkbenchNodeId,
    selectWorkbenchNode: workbenchNodeSelection.selectWorkbenchNodeFromShortcut,
    workbenches
  })
  const { selectTerminalFromTitle } = workbenchNodeSelection
  const { fitCanvas, zoomCanvasIn, zoomCanvasOut } = useCanvasViewportActions({
    onUserAction: cancelAllLayoutFocus,
    reactFlowInstanceRef
  })
  const minimapNodeInteraction = derived.useMinimapNodeInteraction(
    currentWorkbench?.agents,
    setHoveredTerminalBlockId,
    terminalBlocksById,
    terminalGroupsById
  )
  const resizeTerminalBlock = useTerminalBlockResizeAction({
    currentWorkbench,
    currentWorkspace,
    layoutCommitQueue,
    setCurrentGraph
  })
  const terminalGroupActions = useTerminalGroupActions({
    currentWorkbench,
    currentWorkspace,
    interruptTerminal,
    onEditGroup: beginTerminalGroupSelection,
    restartTerminal,
    setCurrentGraph,
    setSelectedTerminalGroupId,
    startTerminalCombination,
    terminalBlocksById
  })
  const updateGraphViewport = useAppShellGraphViewportUpdate(
    currentWorkbench,
    currentWorkspace,
    setCurrentGraph
  )
  const terminalFlowNodeHandlers = useMemo(
    () => ({
      onStart: startTerminal,
      onStop: interruptTerminal,
      onQuickLaunch: quickLaunchTerminal,
      onRestart: restartTerminal,
      onToggleRetention: toggleTerminalRetention,
      onDelete: blockActions.deleteTerminalBlock,
      onUpdateDefinition: updateTerminalDefinition,
      onCopyServiceEndpoint: copyServiceEndpoint,
      onOpenServiceEndpoint: openServiceEndpoint,
      onLocateManagedServiceOwner: locateManagedServiceOwner,
      onDismissPortConflict: dismissPortConflict,
      onRunFromHere: (block: TerminalBlockSnapshot) => startWorkflow(block.id),
      onStopWorkflow: stopWorkflow,
      onViewIdentityStale: reconcileStaleTerminalView,
      onInput: writeTerminal,
      onPaste: writeTerminalImmediately,
      onResize: resizeTerminal,
      onResizeBlock: resizeTerminalBlock,
      onSelect: (block: TerminalBlockSnapshot) => selectTerminalFromTitle(block.id),
      onToggleTerminalGroupCandidate: (block: TerminalBlockSnapshot) =>
        selectTerminalBlock(block.id, true),
      ...terminalGroupActions
    }),
    [
      blockActions.deleteTerminalBlock,
      copyServiceEndpoint,
      dismissPortConflict,
      interruptTerminal,
      quickLaunchTerminal,
      reconcileStaleTerminalView,
      resizeTerminal,
      resizeTerminalBlock,
      restartTerminal,
      toggleTerminalRetention,
      locateManagedServiceOwner,
      openServiceEndpoint,
      selectTerminalFromTitle,
      selectTerminalBlock,
      startTerminal,
      terminalGroupActions,
      startWorkflow,
      stopWorkflow,
      updateTerminalDefinition,
      writeTerminal,
      writeTerminalImmediately
    ]
  )
  const initialNodes = useWorkbenchFlowNodes({
    setNodeTemplates: nodeStore.setNodeTemplates,
    agentToolApprovals,
    canvasArrangementMotion: canvasArrangement.motionChoreography,
    currentWorkbench,
    currentWorkspace,
    graph,
    handlers: terminalFlowNodeHandlers,
    hoveredTerminalBlockId,
    selectedAgentId,
    editingTerminalGroupId,
    isTerminalGroupSelectionMode,
    selectedTerminalBlockIds,
    selectedTerminalGroupId,
    protectedLayoutNodeIds,
    terminalWorkflowBuildPresentation,
    onAgentGraphUpdated,
    setNodes: nodeStore.setNodes,
    terminalStateStore: terminalStateProjection.store,
    activeWorkflowRunIdByRootBlockId: terminalWorkflow.activeRunIdByRootBlockId,
    stoppingWorkflowRunIds: terminalWorkflow.stoppingRunIds,
    launchCommandEditRequest:
      launchCommandEditRequest?.workspaceId === currentWorkspace?.workspaceId
        ? launchCommandEditRequest
        : null,
    workflowNodeStates: terminalWorkflow.nodeStates,
    pendingAgentRemovals: agentActions.pendingAgentRemovals,
    onRemoveAgent: agentActions.removeWorkspaceAgent,
    onMcpCapabilityChange: agentActions.updateWorkspaceAgentMcpCapability,
    onRenameAgent: agentActions.renameWorkspaceAgent,
    onResizeAgent: agentActions.resizeWorkspaceAgent,
    onSelectAgent: workbenchNodeSelection.selectAgentFromTitle
  })
  useAgentActivityNotificationNavigation({
    currentWorkbench,
    focusWorkbenchNode,
    nodeStore,
    onHandled: onAgentActivityNavigationHandled,
    reactFlowInstanceRef,
    request: agentActivityNavigationRequest,
    selectWorkspace: branchWorkspaceActions.selectWorkspaceWithResult,
    workbenches
  })
  const blockTemplates = useBlockTemplateActions({
    currentWorkbench,
    currentWorkspace,
    nodeStore,
    notifications,
    protectedNodeIds: protectedLayoutNodeIds,
    reactFlowInstanceRef,
    setCurrentGraph,
    terminalWorkflow
  })
  const applicationShortcutActions = useAppShellShortcutActions({
    addProject,
    createAgent: agentActions.createWorkspaceAgent,
    createBranchWorkspace: shortcutNavigation.requestBranchWorkspaceCreation,
    createTerminal: createTerminalBlock,
    executeQuickExecutionSlot: quickExecution.executeSlot,
    fitCanvas,
    groupTerminals: () =>
      derived.createGroupAtWindowCenter(
        reactFlowInstanceRef.current,
        blockActions.createTerminalGroup
      ),
    hasMultipleWorkspaces: derived.hasMultipleWorkspaces(workbenches),
    hasWorkbench: Boolean(currentWorkbench),
    isDesktopRuntime,
    isGroupSelectionMode: isTerminalGroupSelectionMode,
    isSettingsOpen: applicationSettings.isOpen,
    navigateWorkspace: shortcutNavigation.navigateWorkspace,
    openSettings: applicationSettings.open,
    selectCanvasNode: shortcutNavigation.selectCanvasNode,
    toggleMinimap: shortcutNavigation.toggleMinimap,
    toggleSidebar: toggleProjectSidebar,
    zoomCanvasIn,
    zoomCanvasOut
  })
  useApplicationShortcuts({
    actions: applicationShortcutActions,
    bindings,
    platform: shortcutPlatform
  })
  const { bindQuickExecutionFromNodeDrop, commitWorkbenchNodeDrag } = useAppShellNodeDragActions({
    addQuickExecutionTarget: quickExecution.addTarget,
    cancelNodeDrag,
    graph,
    layoutSaveFailedMessage: t('canvas.layoutSaveFailed'),
    layoutSaveFailedTitle: t('canvas.layoutSaveFailedTitle'),
    nodeStore,
    notify: notifications.notify,
    onNodeDragStop
  })
  return (
    <AppShellProviders {...{ notifications, onAgentActivityNavigate, terminalSurfaceRegistry }}>
      <WorkspaceTerminalHandoff
        key={JSON.stringify([currentWorkbench?.project.id, graph?.workspaceId])}
        ref={handoffRef}
        readSession={terminalStateProjection.readSession}
      />
      <main
        className={derived.appShellClassName(
          shortcutPlatform,
          isWindowFullScreen,
          isProjectSidebarCollapsed
        )}
        aria-label={t('app.workspace')}
      >
        <AppShellProjectArea
          settings={
            <AppShellSettings
              {...{ zoomOnBlankClick, changeZoomOnBlankClick }}
              workspaceDefaultsSettings={workspaceInitialization.renderSettings(
                workbenches,
                applicationSettings.close
              )}
              {...{ agentCreation, applicationSettings, bindings }}
              restoreFocusRef={isProjectSidebarCollapsed ? projectSidebarToggleRef : undefined}
              changeBinding={changeBinding}
              changeFollowQuickExecutionTarget={quickExecution.changeFollowQuickExecutionTarget}
              changeReduceVisualNoise={changeReduceVisualNoise}
              {...{ nodeFocusMode, changeNodeFocusMode }}
              changeTerminalScrollback={changeTerminalScrollback}
              changeTerminalWorkflowBuildMode={changeTerminalWorkflowBuildMode}
              followQuickExecutionTarget={quickExecution.followQuickExecutionTarget}
              {...{ resetAllBindings, reduceVisualNoise, shortcutPlatform }}
              {...{ terminalScrollbackRows, terminalWorkflowBuildMode }}
            />
          }
          {...{ workbenches, currentWorkbench, isDesktopRuntime, shortcutTooltips }}
          {...{ selectedAgentId, onAgentActivityNavigate }}
          pendingAgentRemovals={agentActions.pendingAgentRemovals}
          onReturnToCanvas={workbenchNodeSelection.clearWorkbenchSelection}
          isCollapsed={isProjectSidebarCollapsed}
          toggleRef={projectSidebarToggleRef}
          motion={projectSidebarMotion}
          toggleTooltip={shortcutTooltips.toggleSidebar}
          onToggle={toggleProjectSidebar}
          intent={shortcutNavigation.projectSidebarIntent}
          isReorderPending={isReorderingProject}
          onArchiveBranchWorkspace={branchWorkspaceActions.archiveBranchWorkspace}
          onCheckoutMainBranch={branchWorkspaceActions.checkoutMainBranch}
          onCreateIssueWorkspace={workspaceInitialization.createIssueWorkspace}
          onProjectChanged={updateIssueRepository}
          onCreateBranchWorkspace={workspaceInitialization.createBranchWorkspace}
          {...{ onAddProject: addProject, onRemoveProject: removeProject }}
          onReorderProject={reorderProject}
          onSelectWorkspace={branchWorkspaceActions.selectWorkspace}
        />
        <WorkbenchCanvas
          blockTemplates={blockTemplates}
          approvalIntents={agentToolApprovals.approvals}
          agentProviders={agentCreation.enabledCreatableAgentProviders}
          defaultAgentProviderId={agentCreation.effectiveAgentProviderId}
          isDesktopRuntime={isDesktopRuntime}
          initialWorkbenchLoadPhase={initialWorkbenchLoad.phase}
          isCreatingAgent={agentActions.isCreatingAgent}
          isAgentProviderDiscoveryPending={
            agentCreation.creatableAgentProviders.state.status === 'loading'
          }
          terminalRuntimeAvailability={terminalRuntimeAvailability}
          currentWorkbench={currentWorkbench}
          currentWorkspace={currentWorkspace}
          notifications={notifications}
          {...{ nodeStore, initialNodes }}
          nodeTypes={workbenchNodeTypes}
          canvasSizeRef={canvasSizeRef}
          canvasLeftInset={isProjectSidebarCollapsed ? 0 : projectSidebarExpandedWidth}
          centerMotionRef={projectSidebarMotion.centerRef}
          reactFlowInstanceRef={reactFlowInstanceRef}
          spatialMotionRef={projectSidebarMotion.spatialRef}
          statusbarMotionRef={projectSidebarMotion.statusbarRef}
          minimapNodeInteraction={minimapNodeInteraction}
          reduceVisualNoise={reduceVisualNoise}
          terminalWorkflow={terminalWorkflow}
          terminalWorkflowBuildPresentation={terminalWorkflowBuildPresentation}
          {...{ shortcutPlatform, shortcutTooltips }}
          shortcutBindings={bindings}
          placementTemplate={blockTemplates.placementTemplate}
          onCancelBlockTemplatePlacement={blockTemplates.cancelPlacement}
          onPlaceBlockTemplate={blockTemplates.place}
          onRequestSaveBlockTemplate={blockTemplates.requestSave}
          isCanvasArrangementPending={canvasArrangement.isPending}
          onArrangeCanvasSelection={canvasArrangement.arrange}
          onOrganizeCanvas={canvasArrangement.organize}
          onMoveCanvasStack={canvasArrangement.moveStack}
          onSaveCanvasLayerOrder={canvasArrangement.saveLayerOrder}
          onDeleteTerminalScope={blockActions.deleteTerminalScope}
          onAddQuickExecutionTarget={quickExecution.addTarget}
          onClearQuickExecutionSlot={quickExecution.clearSlot}
          onExecuteQuickExecutionTarget={quickExecution.executeTarget}
          onReorderQuickExecutionSlots={quickExecution.reorderSlots}
          onQuickExecutionNodeDrop={bindQuickExecutionFromNodeDrop}
          onQuickExecutionDragPreview={clearTerminalGroupDropPreview}
          isMinimapCollapsed={shortcutNavigation.isMinimapCollapsed}
          onToggleMinimap={shortcutNavigation.toggleMinimap}
          onZoomCanvasIn={zoomCanvasIn}
          onZoomCanvasOut={zoomCanvasOut}
          onFitCanvas={fitCanvas}
          onOpenProject={addProject}
          onCreateBranchWorkspace={workspaceInitialization.createBranchWorkspace}
          onRetryInitialWorkbenchLoad={initialWorkbenchLoad.retry}
          onCreateTerminalBlock={createTerminalBlock}
          onCreateWorkspaceAgent={agentActions.createWorkspaceAgent}
          onOpenAgentSettings={applicationSettings.openAgents}
          onSelectDefaultAgentProvider={agentCreation.changePreferredProvider}
          onCreateTerminalGroup={blockActions.createTerminalGroup}
          onCancelTerminalGroupSelection={cancelTerminalGroupSelection}
          isTerminalGroupSelectionMode={isTerminalGroupSelectionMode}
          editingTerminalGroupId={editingTerminalGroupId}
          selectedTerminalGroupCandidateCount={derived.groupMemberCount(
            graph,
            editingTerminalGroupId
          )}
          onNodesChange={workbenchNodeSelection.onNodesChange}
          onNodeClick={workbenchNodeSelection.selectWorkbenchNode}
          onPaneClick={workbenchNodeSelection.clearWorkbenchSelection}
          onNodeDrag={previewTerminalGroupDrop}
          onNodeDragStart={onNodeDragStart}
          onCancelNodeDrag={cancelNodeDrag}
          onNodeDragStop={commitWorkbenchNodeDrag}
          onViewportChange={updateGraphViewport}
          onViewportInteractionStart={cancelAllLayoutFocus}
          terminalZoomRasterCoordinator={terminalRendering}
          onMinimapNodeClick={focusWorkbenchNode}
          getMiniMapNodeColor={minimapAppearance.getMiniMapNodeColor}
          getMiniMapNodeStrokeColor={minimapAppearance.getMiniMapNodeStrokeColor}
          getMiniMapNodeClassName={minimapAppearance.getMiniMapNodeClassName}
        />
      </main>
    </AppShellProviders>
  )
}
