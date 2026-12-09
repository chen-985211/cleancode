import { useCallback, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import type { WorkspaceFilesPanelLayout } from '../../../contexts/project/presentation/components/workspace-files/WorkspaceFilesPanel'
import {
  ProjectTodoDrawer,
  type ProjectTodoDrawerHandle
} from '../../../contexts/todo/presentation/ProjectTodoDrawer'
import { TodoWorkspaceAction } from './TodoWorkspaceAction'
import type { WorkbenchFlowNode } from '../types/workbenchFlowNode'
import type { WorkbenchCanvasProps } from './workbenchCanvasProps'
import type { useBlockTemplateCanvasInteraction } from './creation/useBlockTemplateCanvasInteraction'
import type { useCanvasConnectionInteraction } from './useCanvasConnectionInteraction'

import type { useCanvasObjectContextMenu } from './menus/useCanvasObjectContextMenu'
import type { useCanvasPaneContextMenu } from './menus/useCanvasPaneContextMenu'
import { minimumWorkbenchCreationCanvasWidth } from './viewport/workbenchCanvasSafeViewport'
import { isWorkbenchDirectZoomActive } from './viewport/workbenchDirectZoom'
import { isWorkbenchViewportMotionActive } from './viewport/workbenchViewportMotion'
import { isolateCoveredWorkbenchControls } from './isolateCoveredWorkbenchControls'

// Keep the file sidebar's close and tree buttons exposed, even at the narrowest split.
const fileSidebarActionWidth = 48

export function useWorkbenchPaneInteraction({
  currentWorkbench,
  onCreateBranchWorkspace,
  workbenchWidth,
  statusbarMinimumWidth,
  editingTerminalGroupId,
  reactFlowInstanceRef,
  objectContextMenu,
  paneContextMenu,
  connectionInteraction,
  templateInteraction,
  placing,
  nodes,
  onPaneClick,
  canvasBusy
}: {
  currentWorkbench: WorkbenchCanvasProps['currentWorkbench']
  onCreateBranchWorkspace?: WorkbenchCanvasProps['onCreateBranchWorkspace']
  workbenchWidth: number
  statusbarMinimumWidth: number
  editingTerminalGroupId: string | null
  reactFlowInstanceRef: WorkbenchCanvasProps['reactFlowInstanceRef']
  objectContextMenu: ReturnType<typeof useCanvasObjectContextMenu>
  paneContextMenu: ReturnType<typeof useCanvasPaneContextMenu>
  connectionInteraction: ReturnType<typeof useCanvasConnectionInteraction>
  templateInteraction: ReturnType<typeof useBlockTemplateCanvasInteraction>
  placing: boolean
  nodes: readonly WorkbenchFlowNode[]
  onPaneClick: WorkbenchCanvasProps['onPaneClick']
  canvasBusy: boolean
}) {
  const drawer = useRef<ProjectTodoDrawerHandle>(null)
  const [filesPanel, setFilesPanel] = useState<WorkspaceFilesPanelLayout | null>(null)
  const availableWidthOnRight = Math.max(0, (filesPanel?.width ?? 0) - fileSidebarActionWidth)
  const coveredPanel = availableWidthOnRight > 0 ? filesPanel?.element : undefined
  const isolateCoveredControls = useCallback(
    (dock: HTMLElement) => coveredPanel && isolateCoveredWorkbenchControls(dock, coveredPanel),
    [coveredPanel]
  )
  const idlePress = useRef(false)
  const dismissedOnLastClick = useRef(false)

  function canvasHasInteraction() {
    const instance = reactFlowInstanceRef.current
    return (
      canvasBusy ||
      !!editingTerminalGroupId ||
      (instance &&
        (isWorkbenchDirectZoomActive(instance) || isWorkbenchViewportMotionActive(instance))) ||
      placing ||
      objectContextMenu.isOpen ||
      paneContextMenu.isOpen ||
      !!templateInteraction.canvasSelection ||
      nodes.some((node) => node.selected || node.dragging) ||
      connectionInteraction.flowProps.edges.some((edge) => edge.selected)
    )
  }

  function capturePress(event: PointerEvent) {
    // Outside presses can close a canvas menu before React Flow delivers the pane click.
    idlePress.current =
      !!drawer.current?.open &&
      event.button === 0 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      event.target instanceof Element &&
      event.target.classList.contains('react-flow__pane') &&
      !canvasHasInteraction()
  }

  function click(event: MouseEvent) {
    // After dismissal, later clicks in the same native sequence still belong to the drawer.
    if (dismissedOnLastClick.current && event.detail > 1) return
    dismissedOnLastClick.current = false
    if (drawer.current?.open && idlePress.current && !canvasHasInteraction()) {
      idlePress.current = false
      dismissedOnLastClick.current = true
      drawer.current.close()
      return
    }
    connectionInteraction.clearSelection()
    objectContextMenu.close()
    paneContextMenu.close()
    if (placing) return
    templateInteraction.clearSelection()
    onPaneClick(drawer.current?.open ? 'preserve-viewport' : undefined)
  }

  function onNodeContextMenu(event: MouseEvent<Element>, node: WorkbenchFlowNode) {
    if (node.type === 'terminalGroup' && node.id === editingTerminalGroupId) {
      objectContextMenu.close()
      paneContextMenu.open(event)
      return
    }
    paneContextMenu.close()
    objectContextMenu.onNodeContextMenu(event, node)
  }

  return {
    setFilesPanel,
    onNodeContextMenu,
    capturePress,
    click,
    drawer:
      currentWorkbench && window.cleancode?.listTodos ? (
        <ProjectTodoDrawer
          projectId={currentWorkbench.project.id}
          renderWorkspaceAction={
            onCreateBranchWorkspace &&
            ((branchName) => (
              <TodoWorkspaceAction
                branchName={branchName}
                projectDirectory={currentWorkbench.project.directory}
                onCreate={(name, base) => onCreateBranchWorkspace(currentWorkbench, name, base)}
              />
            ))
          }
          canvasWidth={workbenchWidth}
          availableWidthOnRight={availableWidthOnRight}
          reservedCanvasWidth={Math.max(minimumWorkbenchCreationCanvasWidth, statusbarMinimumWidth)}
          api={window.cleancode}
          ref={drawer}
          onCover={isolateCoveredControls}
        />
      ) : null
  }
}
