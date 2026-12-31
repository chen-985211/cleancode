import { createPortal } from 'react-dom'
import { WorkbenchCanvasAssets } from './WorkbenchCanvasAssets'
import type { WorkspaceFilesTarget } from '../../../contexts/project/presentation/components/workspace-files/WorkspaceFilesControl'
import { useWorkbenchNodeDragSession } from './nodes/useWorkbenchNodeDragSession'
import { useWorkbenchCanvasSize } from './viewport/useWorkbenchCanvasSize'
import { useStatusbarMinimumWidth } from './useStatusbarMinimumWidth'
import { useTerminalObjectMotionWorkload } from '../context-adapters/run/useTerminalObjectMotionWorkload'
import { defaultReduceCanvasVisualNoise } from '../app-features/settings/canvasVisualNoisePreference'
import { Panel, ReactFlow, type Edge, type Connection, type ReactFlowInstance } from '@xyflow/react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'

import {
  defaultCanvasViewport,
  maximumCanvasZoom,
  minimumCanvasZoom
} from '../../../contexts/block-graph/application/dto/BlockGraphSnapshot'
import { CanvasMinimap, type MinimapViewportCenter } from './minimap/CanvasMinimap'
import { isolateWorkbenchNodeDragChanges } from './nodes/isolateWorkbenchNodeDragChanges'
import { filterMinimapNodes } from './minimap/minimapInteraction'
import type { WorkbenchFlowNode } from '../types/workbenchFlowNode'
import { inactiveTerminalWorkflowController } from '../coordinators/inactiveTerminalWorkflowController'
import { WorkbenchToolbar } from './toolbar/WorkbenchToolbar'
import { workbenchEdgeTypes } from './nodes/workbenchNodeTypes'
import { useI18n } from '../../i18n/useI18n'
import { useWorkbenchNodes } from './nodes/workbenchNodeStore'
import {
  LiveBlockTemplatePlacementPreview,
  type PlacementPreviewHandle
} from './creation/LiveBlockTemplatePlacementPreview'
import { useBlockTemplateCanvasInteraction } from './creation/useBlockTemplateCanvasInteraction'
import { CanvasArrangementSelectionOverlay } from '../../../contexts/canvas-arrangement/presentation/components/CanvasArrangementOverlay'
import { projectCanvasArrangementSelectionOntoNodes } from '../projections/workbenchCanvasArrangementSelection'
import { useWorkbenchCanvasArrangement } from '../context-adapters/canvas-arrangement/useWorkbenchCanvasArrangement'
import { useCanvasObjectContextMenu } from './menus/useCanvasObjectContextMenu'
import { useWorkbenchPaneInteraction } from './useWorkbenchPaneInteraction'
import { WorkbenchCanvasBottomControls } from './WorkbenchCanvasBottomControls'
import { toQuickExecutionTarget } from '../../../contexts/block-graph/presentation/view-models/quickExecutionProjection'
import { CanvasInitialWorkbenchState, CanvasStatusbar } from './WorkbenchCanvasStates'
import { CanvasMenuMotionProvider } from './menus/CanvasMenuMotionProvider'
import { useCanvasPaneContextMenu } from './menus/useCanvasPaneContextMenu'
import { isTerminalConnectionAllowedInCanvasScope } from '../../../contexts/block-graph/presentation/view-models/terminalConnectionScope'
import { useCanvasConnectionInteraction } from './useCanvasConnectionInteraction'
import { cancelWorkbenchViewportMotion } from './viewport/workbenchViewportMotion'
import { cancelWorkbenchDirectZoom } from './viewport/workbenchDirectZoom'
import { workbenchDragAutoPanSpeed } from './viewport/workbenchDragAutoPan'
import { isApplyingWorkbenchViewport } from './viewport/workbenchViewportAdapter'
import { useCanvasMoveHandlers } from './viewport/useCanvasMoveHandlers'
import { useWorkbenchDirectZoom } from './viewport/useWorkbenchDirectZoom'
import { useWorkbenchCanvasOrganization } from './viewport/useWorkbenchCanvasOrganization'
import {
  centerCanvasViewportOnMinimapPoint,
  persistCanvasViewportFromMoveEnd,
  restoreCanvasViewport,
  subscribeCanvasViewportMotionCompletion,
  synchronizeCanvasViewportFromMove
} from './viewport/workbenchCanvasViewport'
import {
  nodeGestureThresholdPixels,
  resolveQuickExecutionDropTarget,
  resolveQuickExecutionNodeTarget,
  resolveTerminalCreationGroupId,
  toWorkbenchFlowPosition
} from './workbenchCanvasInteractionTargets'
import { useWorkbenchCanvasViewportRestoration } from './viewport/useWorkbenchCanvasViewportRestoration'
import { useCanvasLabelDragging } from './useCanvasLabelDragging'
import { useWorkbenchCanvasEdges } from './useWorkbenchCanvasEdges'
import { useWorkbenchCanvasLayers } from './useWorkbenchCanvasLayers'
import type { WorkbenchCanvasProps } from './workbenchCanvasProps'
import { ignoreAppNotifications } from '../../shared/notifications/appNotifications'
import {
  createWorkbenchCanvasViewportStore,
  useWorkbenchCanvasDetailLevel
} from './viewport/workbenchCanvasViewportStore'

export function WorkbenchCanvas({
  approvalIntents = [],
  agentProviders = [],
  isDesktopRuntime,
  initialWorkbenchLoadPhase = 'ready',
  isCreatingAgent = false,
  isAgentProviderDiscoveryPending = false,
  defaultAgentProviderId = null,
  terminalRuntimeAvailability,
  blockTemplates,
  currentWorkbench,
  currentWorkspace,
  notifications = ignoreAppNotifications,
  nodeStore,
  initialNodes,
  nodeTypes,
  canvasSizeRef,
  canvasLeftInset = 0,
  centerMotionRef,
  reactFlowInstanceRef,
  spatialMotionRef,
  statusbarMotionRef,
  minimapNodeInteraction,
  reduceVisualNoise = defaultReduceCanvasVisualNoise,
  terminalWorkflow,
  terminalWorkflowBuildPresentation = null,
  shortcutTooltips,
  shortcutPlatform = 'mac',
  shortcutBindings,
  placementTemplate,
  onPlaceBlockTemplate,
  onCancelBlockTemplatePlacement,
  onRequestSaveBlockTemplate,
  isCanvasArrangementPending = false,
  onArrangeCanvasSelection,
  onOrganizeCanvas,
  onMoveCanvasStack,
  onSaveCanvasLayerOrder,
  onDeleteTerminalScope,
  onAddQuickExecutionTarget,
  onClearQuickExecutionSlot,
  onExecuteQuickExecutionTarget,
  onReorderQuickExecutionSlots,
  onQuickExecutionNodeDrop,
  onQuickExecutionDragPreview,
  isMinimapCollapsed,
  onToggleMinimap,
  onZoomCanvasIn,
  onZoomCanvasOut,
  onFitCanvas,
  onCreateBranchWorkspace,
  onOpenProject,
  onRetryInitialWorkbenchLoad,
  onCreateTerminalBlock,
  onCreateWorkspaceAgent,
  onOpenAgentSettings,
  onSelectDefaultAgentProvider,
  onCreateTerminalGroup,
  onCancelTerminalGroupSelection,
  editingTerminalGroupId = null,
  isTerminalGroupSelectionMode,
  selectedTerminalGroupCandidateCount,
  onNodesChange,
  onNodeClick,
  onPaneClick,
  onNodeDrag,
  onNodeDragStart,
  onCancelNodeDrag,
  onNodeDragStop,
  onViewportChange,
  onViewportInteractionStart,
  terminalZoomRasterCoordinator,
  onMinimapNodeClick,
  getMiniMapNodeColor,
  getMiniMapNodeStrokeColor,
  getMiniMapNodeClassName
}: WorkbenchCanvasProps) {
  const { t } = useI18n()
  const graph = currentWorkbench?.graph ?? null
  const nodes = useWorkbenchNodes(nodeStore, initialNodes)
  useTerminalObjectMotionWorkload(nodes, terminalZoomRasterCoordinator)
  const [navigationLayer, setNavigationLayer] = useState<HTMLDivElement | null>(null)
  const minimapNodes = useMemo(() => filterMinimapNodes(nodes), [nodes])
  const workflow = terminalWorkflow ?? inactiveTerminalWorkflowController
  const edges = useWorkbenchCanvasEdges({
    approvalIntents,
    currentWorkbench,
    terminalWorkflowBuildPresentation,
    workflow,
    nodes
  })
  const layers = useWorkbenchCanvasLayers({
    currentWorkbench,
    nodes,
    edges,
    onNodeDragStart,
    onNodeDragStop,
    onCancelNodeDrag,
    onMoveCanvasStack,
    onSaveCanvasLayerOrder
  })
  const [isQuickExecutionDropTarget, setIsQuickExecutionDropTarget] = useState(false)
  const [quickExecutionContainer, setQuickExecutionContainer] = useState<HTMLDivElement | null>(
    null
  )
  const statusbarMinimumWidth = useStatusbarMinimumWidth(quickExecutionContainer)
  const canvasArrangement = useWorkbenchCanvasArrangement({
    currentWorkbench,
    currentWorkspace,
    nodeStore,
    nodes,
    onCancelNodeDrag,
    onMoveCanvasStack: layers.onMoveCanvasStack,
    onNodeDragStart: layers.onNodeDragStart
  })
  const objectContextMenu = useCanvasObjectContextMenu({
    edges: layers.edges,
    graph,
    nodes: layers.nodes,
    onRequestSaveBlockTemplate,
    onRequestDeleteTerminalScope: onDeleteTerminalScope,
    onRequestQuickExecutionBinding: onAddQuickExecutionTarget
      ? (target) => void onAddQuickExecutionTarget(toQuickExecutionTarget(target))
      : undefined
  })
  const canvasOrganization = useWorkbenchCanvasOrganization({
    items: canvasArrangement.items,
    currentWorkbench,
    currentWorkspace,
    editingTerminalGroupId,
    isDesktopRuntime,
    isCanvasArrangementPending,
    isTerminalGroupSelectionMode,
    placementTemplate,
    shortcutBindings,
    shortcutPlatform,
    onOrganizeCanvas,
    onUserAction: onViewportInteractionStart,
    onFailure: () =>
      notifications.notify({
        kind: 'error',
        title: t('canvas.arrangement.failedTitle'),
        message: t('canvas.arrangement.failed')
      }),
    reactFlowInstanceRef
  })
  const canCreateOnCanvas = isDesktopRuntime && Boolean(currentWorkbench)
  const defaultProvider = agentProviders.find(
    ({ descriptor }) => descriptor.id === defaultAgentProviderId
  )
  const paneContextMenu = useCanvasPaneContextMenu({
    agentCreation: defaultProvider && {
      provider: defaultProvider.descriptor,
      disabled: !canCreateOnCanvas || isCreatingAgent || isAgentProviderDiscoveryPending,
      onCreate: onCreateWorkspaceAgent
    },
    canCreateTerminal: canCreateOnCanvas,
    canGroupTerminals: canCreateOnCanvas && !editingTerminalGroupId,
    canOrganizeCanvas: canvasOrganization.canOrganizeCanvas,
    onOrganizeCanvas: () => {
      void canvasOrganization.organize()
    },
    graphId: graph?.id ?? null,
    isBlocked: Boolean(placementTemplate),
    shortcutTooltips,
    onBeforeOpen: objectContextMenu.close,
    onCreateTerminal: (screenPosition) => {
      const position = toWorkbenchFlowPosition(reactFlowInstanceRef.current, screenPosition)
      onCreateTerminalBlock({
        position,
        terminalGroupId: resolveTerminalCreationGroupId(graph, editingTerminalGroupId, position)
      })
    },
    onCreateTerminalGroup: (screenPosition) => {
      onCreateTerminalGroup(toWorkbenchFlowPosition(reactFlowInstanceRef.current, screenPosition))
    }
  })
  const connectionInteraction = useCanvasConnectionInteraction({
    edges: objectContextMenu.edges,
    graph,
    editingTerminalGroupId,
    isBlocked: Boolean(placementTemplate) || isTerminalGroupSelectionMode,
    onBeforeOpen: () => {
      objectContextMenu.close()
      paneContextMenu.close()
    },
    onDeleteEdges: workflow.deleteEdges,
    onSelectEdge: () => nodeStore.selection.select(null),
    onNodeClick
  })
  const [viewportStore] = useState(() =>
    createWorkbenchCanvasViewportStore(graph?.viewport ?? defaultCanvasViewport)
  )
  const canvasDetailLevel = useWorkbenchCanvasDetailLevel(viewportStore, reduceVisualNoise)
  const [viewportMotionInstance, setViewportMotionInstance] = useState<ReactFlowInstance<
    WorkbenchFlowNode,
    Edge
  > | null>(null)
  const fileTarget = useRef<WorkspaceFilesTarget>(null)
  const canvasSurfaceRef = useRef<HTMLDivElement | null>(null)
  const { canvasSize, workbenchWidth } = useWorkbenchCanvasSize(
    canvasSurfaceRef,
    canvasLeftInset,
    canvasSizeRef
  )
  const nodeDragSession = useWorkbenchNodeDragSession({
    instanceRef: reactFlowInstanceRef,
    nodeStore,
    surfaceRef: canvasSurfaceRef,
    onCancel: layers.onCancelNodeDrag
  })
  const activeDraggedNodeRef = nodeDragSession.activeRef
  const cancelledDragIdRef = nodeDragSession.cancelledRef
  const labelDragging = useCanvasLabelDragging({
    instanceRef: reactFlowInstanceRef,
    surfaceRef: canvasSurfaceRef,
    nodeStore,
    onStart: (event, node, ids) => {
      cancelWorkbenchViewportMotion(reactFlowInstanceRef.current ?? undefined)
      cancelWorkbenchDirectZoom(reactFlowInstanceRef.current ?? undefined)
      onViewportInteractionStart?.()
      layers.onNodeDragStart(event, node, ids)
    },
    onPreview: onNodeDrag,
    onCommit: layers.onNodeDragStop,
    onViewportChange,
    onCancel: layers.onCancelNodeDrag
  })
  const restoredGraphIdRef = useRef<string | null>(null)
  const isRestoringViewportRef = useRef(false)
  const onViewportChangeRef = useRef(onViewportChange)
  const terminalZoomRasterCoordinatorRef = useRef(terminalZoomRasterCoordinator)
  const viewportMoveCompletionRef = useRef<'controller' | 'node-drag' | null>(null)
  const unsubscribeViewportMotionRef = useRef<(() => void) | null>(null)
  const placementPreviewRef = useRef<PlacementPreviewHandle>(null)
  const templateInteraction = useBlockTemplateCanvasInteraction({
    arrangement: canvasArrangement.arrangement,
    items: canvasArrangement.items,
    graph,
    nodes,
    onCancelPlacement: onCancelBlockTemplatePlacement,
    onPlace: onPlaceBlockTemplate,
    placementPreviewRef,
    placementTemplate,
    reactFlowInstanceRef,
    shortcutPlatform
  })
  const paneInteraction = useWorkbenchPaneInteraction({
    onCreateBranchWorkspace,
    currentWorkbench,
    workbenchWidth,
    statusbarMinimumWidth,
    objectContextMenu,
    paneContextMenu,
    editingTerminalGroupId,
    reactFlowInstanceRef,
    connectionInteraction,
    templateInteraction,
    placing: !!placementTemplate,
    nodes,
    onPaneClick,
    canvasBusy: isTerminalGroupSelectionMode || isCanvasArrangementPending
  })
  useWorkbenchDirectZoom({
    canvasSurfaceRef,
    onViewportInteractionStart: () => {
      canvasOrganization.cancelFocus()
      onViewportInteractionStart?.()
    },
    reactFlowInstanceRef,
    viewportMotionInstance
  })
  const moveCanvasViewportToMinimapCenter = (
    center: MinimapViewportCenter,
    persistViewport: boolean
  ): void => {
    const instance = reactFlowInstanceRef.current

    if (!instance) return

    centerCanvasViewportOnMinimapPoint({
      center,
      canvasSize,
      instance,
      persistViewport,
      onViewportChange,
      projectCanvasViewport: viewportStore.setViewport
    })
  }
  useEffect(() => {
    onViewportChangeRef.current = onViewportChange
    terminalZoomRasterCoordinatorRef.current = terminalZoomRasterCoordinator
  }, [onViewportChange, terminalZoomRasterCoordinator])

  useEffect(() => () => unsubscribeViewportMotionRef.current?.(), [])

  const moveHandlers = useCanvasMoveHandlers(viewportStore.getViewport, {
    onMove: (_event, viewport) =>
      synchronizeCanvasViewportFromMove({
        onRasterZoomChange: (zoom) => terminalZoomRasterCoordinator?.updateCanvasZoom(zoom),
        viewport,
        projectCanvasViewport: viewportStore.setViewport
      }),
    onMoveStart: (event) => {
      viewportMoveCompletionRef.current =
        !event && isApplyingWorkbenchViewport(reactFlowInstanceRef.current)
          ? 'controller'
          : activeDraggedNodeRef.current !== null
            ? 'node-drag'
            : null
      terminalZoomRasterCoordinator?.beginInteraction()
      if (event) {
        canvasOrganization.cancelFocus()
        cancelWorkbenchViewportMotion(reactFlowInstanceRef.current ?? undefined)
        cancelWorkbenchDirectZoom(reactFlowInstanceRef.current ?? undefined)
        onViewportInteractionStart?.()
      }
    },
    onMoveEnd: (event, viewport) =>
      persistCanvasViewportFromMoveEnd({
        event,
        isManagedViewportMove: viewportMoveCompletionRef.current !== null,
        isRestoringViewport: isRestoringViewportRef.current,
        onRasterInteractionEnd: (zoom) => terminalZoomRasterCoordinator?.endInteraction(zoom),
        onViewportChange,
        viewport
      })
  })
  useWorkbenchCanvasViewportRestoration({
    currentWorkbench,
    isRestoringViewportRef,
    reactFlowInstanceRef,
    restoredGraphIdRef,
    projectCanvasViewport: viewportStore.setViewport,
    terminalZoomRasterCoordinator
  })

  return (
    <section
      className="app-shell__workspace"
      aria-label={t('canvas.label')}
      style={{ '--cc-canvas-sidebar-inset': `${canvasLeftInset}px` } as CSSProperties}
    >
      <CanvasMenuMotionProvider resetKey={graph?.id ?? null}>
        <div
          ref={canvasSurfaceRef}
          tabIndex={-1}
          data-canvas-detail={canvasDetailLevel}
          data-reduce-visual-noise={reduceVisualNoise ? 'true' : 'false'}
          className={['canvas-surface', placementTemplate ? 'canvas-surface--placing-template' : '']
            .filter(Boolean)
            .join(' ')}
          onKeyDownCapture={(event) => {
            labelDragging.keyDown(event)
            connectionInteraction.onKeyDown(event)
          }}
          onPointerDownCapture={(event) => {
            paneInteraction.capturePress(event)
            if (!labelDragging.begin(event)) templateInteraction.beginSelection(event)
          }}
          onPointerMoveCapture={(event) => {
            if (!labelDragging.preview(event)) templateInteraction.continueInteraction(event)
          }}
          onPointerEnter={placementTemplate ? templateInteraction.continueInteraction : undefined}
          onPointerLeave={templateInteraction.hidePlacementPreview}
          onPointerUpCapture={(event) => {
            if (!labelDragging.commit(event)) templateInteraction.completeSelection(event)
          }}
          onPointerCancelCapture={templateInteraction.cancelSelection}
          onClickCapture={(event) => {
            if (!labelDragging.suppressClick(event)) templateInteraction.placeFromCanvasClick(event)
          }}
          onDragStartCapture={labelDragging.preventNativeDrag}
        >
          <WorkbenchToolbar
            agentProviders={agentProviders}
            defaultAgentProviderId={defaultAgentProviderId}
            shortcutTooltips={shortcutTooltips}
            isDesktopRuntime={isDesktopRuntime}
            isCreatingAgent={isCreatingAgent}
            isAgentProviderDiscoveryPending={isAgentProviderDiscoveryPending}
            hasWorkbench={Boolean(currentWorkbench)}
            isTerminalGroupSelectionMode={isTerminalGroupSelectionMode}
            selectedTerminalGroupCandidateCount={selectedTerminalGroupCandidateCount}
            onCreateWorkspaceAgent={onCreateWorkspaceAgent}
            onOpenAgentSettings={onOpenAgentSettings}
            onSelectDefaultAgentProvider={onSelectDefaultAgentProvider}
            onCancelTerminalGroupSelection={onCancelTerminalGroupSelection}
          />
          <div ref={spatialMotionRef} className="workbench-canvas__spatial-motion-surface">
            <ReactFlow<WorkbenchFlowNode, Edge>
              nodes={projectCanvasArrangementSelectionOntoNodes(
                objectContextMenu.nodes,
                templateInteraction.canvasSelection?.items ?? [],
                canvasArrangement.arrangement
              )}
              {...connectionInteraction.flowProps}
              zIndexMode="manual"
              edgeTypes={workbenchEdgeTypes}
              isValidConnection={(connection: Connection | Edge) =>
                isTerminalConnectionAllowedInCanvasScope(
                  graph,
                  connection.source,
                  connection.target,
                  editingTerminalGroupId
                )
              }
              onConnect={(connection) => void workflow.connect(connection)}
              nodeTypes={nodeTypes}
              nodesDraggable={!isCanvasArrangementPending}
              nodeClickDistance={nodeGestureThresholdPixels}
              nodeDragThreshold={nodeGestureThresholdPixels}
              autoPanSpeed={workbenchDragAutoPanSpeed}
              onInit={(instance) => {
                reactFlowInstanceRef.current = instance
                setViewportMotionInstance((currentInstance) => currentInstance ?? instance)
                unsubscribeViewportMotionRef.current?.()
                unsubscribeViewportMotionRef.current = subscribeCanvasViewportMotionCompletion({
                  instance,
                  onRasterInteractionEnd: (zoom) =>
                    terminalZoomRasterCoordinatorRef.current?.endInteraction(zoom),
                  onViewportChangeRef,
                  projectCanvasViewport: viewportStore.setViewport
                })

                if (currentWorkbench) {
                  terminalZoomRasterCoordinator?.updateCanvasZoom(
                    currentWorkbench.graph.viewport.zoom
                  )
                  restoreCanvasViewport({
                    instance,
                    viewport: currentWorkbench.graph.viewport,
                    graphId: currentWorkbench.graph.id,
                    restoredGraphIdRef,
                    isRestoringViewportRef,
                    projectCanvasViewport: viewportStore.setViewport
                  })
                  return
                }

                const viewport = instance.getViewport()

                terminalZoomRasterCoordinator?.updateCanvasZoom(viewport.zoom)
                viewportStore.setViewport(viewport)
              }}
              onNodesChange={(changes) =>
                onNodesChange(
                  isolateWorkbenchNodeDragChanges(
                    nodeDragSession.projectChanges(changes),
                    activeDraggedNodeRef.current,
                    nodeStore.getNodes()
                  )
                )
              }
              onNodeContextMenu={paneInteraction.onNodeContextMenu}
              onPaneContextMenu={paneContextMenu.open}
              onPaneClick={paneInteraction.click}
              onNodeDragStart={(event, node) => {
                cancelledDragIdRef.current = null
                cancelWorkbenchViewportMotion(reactFlowInstanceRef.current ?? undefined)
                cancelWorkbenchDirectZoom(reactFlowInstanceRef.current ?? undefined)
                onViewportInteractionStart?.()
                setIsQuickExecutionDropTarget(false)
                if (viewportMoveCompletionRef.current === 'node-drag') {
                  viewportMoveCompletionRef.current = null
                }
                const presentedNode = nodeDragSession.begin(node)
                canvasSurfaceRef.current?.classList.add('canvas-surface--dragging-terminal')
                canvasArrangement.dragging.begin(event, presentedNode)
              }}
              onNodeDrag={(event, node) => {
                if (cancelledDragIdRef.current === node.id) return
                if (canvasArrangement.dragging.preview(nodeDragSession.projectNode(node))) return
                const target = resolveQuickExecutionNodeTarget(graph, node)
                const isDropTarget = Boolean(
                  target && resolveQuickExecutionDropTarget(quickExecutionContainer, event)
                )
                setIsQuickExecutionDropTarget(isDropTarget)
                if (isDropTarget) {
                  onQuickExecutionDragPreview?.()
                  return
                }
                onNodeDrag(event, nodeDragSession.projectNode(node))
              }}
              onNodeDragStop={(event, node) => {
                try {
                  if (cancelledDragIdRef.current === node.id) return
                  canvasSurfaceRef.current?.classList.remove('canvas-surface--dragging-terminal')
                  if (canvasArrangement.dragging.commit(nodeDragSession.projectNode(node))) {
                    setIsQuickExecutionDropTarget(false)
                    return
                  }
                  const target = resolveQuickExecutionNodeTarget(graph, node)
                  const isDropTarget = Boolean(
                    target && resolveQuickExecutionDropTarget(quickExecutionContainer, event)
                  )
                  setIsQuickExecutionDropTarget(false)
                  if (isDropTarget && target && onQuickExecutionNodeDrop) {
                    layers.cancelDrag()
                    void onQuickExecutionNodeDrop(target, node)
                    return
                  }
                  void layers.onNodeDragStop(event, nodeDragSession.projectNode(node))
                } finally {
                  activeDraggedNodeRef.current = null
                  if (viewportMoveCompletionRef.current === 'node-drag') {
                    terminalZoomRasterCoordinator?.endInteraction(
                      reactFlowInstanceRef.current?.getZoom()
                    )
                  } else {
                    terminalZoomRasterCoordinator?.requestRasterAlignment()
                  }
                }
              }}
              {...moveHandlers}
              defaultViewport={graph?.viewport ?? defaultCanvasViewport}
              multiSelectionKeyCode={null}
              selectionKeyCode={null}
              minZoom={minimumCanvasZoom}
              maxZoom={maximumCanvasZoom}
              zoomOnDoubleClick={false}
              zoomOnScroll={false}
              proOptions={{ hideAttribution: true }}
            >
              <WorkbenchCanvasAssets
                fileTarget={fileTarget}
                workbench={currentWorkbench}
                instanceRef={reactFlowInstanceRef}
                notifications={notifications}
                nodeStore={nodeStore}
              />
              {navigationLayer &&
                createPortal(
                  <Panel className="canvas-minimap-panel" position="bottom-right">
                    <CanvasMinimap
                      isCollapsed={isMinimapCollapsed}
                      nodes={minimapNodes}
                      canvasSize={canvasSize}
                      viewportStore={viewportStore}
                      shortcutTooltips={shortcutTooltips}
                      minimapNodeInteraction={minimapNodeInteraction}
                      onToggleCollapsed={onToggleMinimap}
                      onZoomOut={onZoomCanvasOut}
                      onZoomIn={onZoomCanvasIn}
                      onFitCanvas={onFitCanvas}
                      onMinimapNodeClick={onMinimapNodeClick}
                      onViewportCenterPreview={(center) =>
                        moveCanvasViewportToMinimapCenter(center, false)
                      }
                      onViewportCenterCommit={(center) =>
                        moveCanvasViewportToMinimapCenter(center, true)
                      }
                      getMiniMapNodeColor={getMiniMapNodeColor}
                      getMiniMapNodeStrokeColor={getMiniMapNodeStrokeColor}
                      getMiniMapNodeClassName={getMiniMapNodeClassName}
                    />
                  </Panel>,
                  navigationLayer
                )}
            </ReactFlow>
            {placementTemplate && templateInteraction.resolvePlacement ? (
              <LiveBlockTemplatePlacementPreview
                key={`${graph?.id}:${placementTemplate.id}`}
                ref={placementPreviewRef}
                resolvePlacement={templateInteraction.resolvePlacement}
                template={placementTemplate}
                viewportStore={viewportStore}
              />
            ) : null}
            <CanvasArrangementSelectionOverlay selection={templateInteraction.canvasSelection} />
          </div>
          <div ref={centerMotionRef} className="workbench-canvas__center-motion-surface">
            <WorkbenchCanvasBottomControls
              quickExecutionContainer={quickExecutionContainer}
              arrangement={canvasArrangement.arrangement}
              currentWorkbench={currentWorkbench}
              isArrangementPending={isCanvasArrangementPending}
              isQuickExecutionDropTarget={isQuickExecutionDropTarget}
              onAddQuickExecutionTarget={onAddQuickExecutionTarget}
              onArrange={onArrangeCanvasSelection}
              onClearQuickExecutionSlot={onClearQuickExecutionSlot}
              onExecuteQuickExecutionTarget={onExecuteQuickExecutionTarget}
              onReorderQuickExecutionSlots={onReorderQuickExecutionSlots}
              reactFlowInstanceRef={reactFlowInstanceRef}
              selection={templateInteraction.canvasSelection}
              shortcutPlatform={shortcutPlatform}
              shortcutTooltips={shortcutTooltips}
              showArrangementSelection={false}
            />
            {!currentWorkbench ? (
              <CanvasInitialWorkbenchState
                isDesktopRuntime={isDesktopRuntime}
                phase={initialWorkbenchLoadPhase}
                onOpenProject={onOpenProject}
                onRetry={onRetryInitialWorkbenchLoad}
              />
            ) : null}
          </div>
          {objectContextMenu.menu}
          {paneContextMenu.menu}
          {connectionInteraction.menu}
        </div>
        <div ref={setNavigationLayer} className="workbench-navigation-layer" />
        {paneInteraction.drawer}
        <CanvasStatusbar
          blockTemplates={blockTemplates}
          fileTarget={fileTarget}
          minimumCanvasWidth={statusbarMinimumWidth}
          onFilesPanelLayoutChange={paneInteraction.setFilesPanel}
          quickExecutionRef={setQuickExecutionContainer}
          motionRef={statusbarMotionRef}
          isDesktopRuntime={isDesktopRuntime}
          terminalRuntimeAvailability={terminalRuntimeAvailability}
          initialWorkbenchLoadPhase={initialWorkbenchLoadPhase}
          currentWorkbench={currentWorkbench}
          currentWorkspace={currentWorkspace}
          notifications={notifications}
        />
      </CanvasMenuMotionProvider>
    </section>
  )
}
