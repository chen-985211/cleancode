import type { NodeChange } from '@xyflow/react'
import { useCallback, type MouseEvent } from 'react'
import { toAgentFlowNodeId } from '../../projections/agentConsoleFlowNode'
import type { WorkbenchFlowNode } from '../../types/workbenchFlowNode'
import { applyWorkbenchNodeChanges } from './applyWorkbenchNodeChanges'
import { workbenchNodeBehaviors } from './workbenchNodeBehavior'
import type { WorkbenchNodeStore } from './workbenchNodeStore'

type NodeTarget = Pick<WorkbenchFlowNode, 'id' | 'type'>

export function useWorkbenchNodeSelection({
  nodeStore,
  focusSelectedWorkbenchNode,
  isTerminalGroupSelectionMode,
  returnToGlobalCanvasView
}: {
  readonly nodeStore: WorkbenchNodeStore
  readonly focusSelectedWorkbenchNode: (nodeId: string) => void
  readonly isTerminalGroupSelectionMode: boolean
  readonly returnToGlobalCanvasView: (
    anchorNodeId: string | null,
    mode?: 'preserve-viewport'
  ) => void
}) {
  const onNodesChange = useCallback(
    (changes: NodeChange<WorkbenchFlowNode>[]) => {
      // All workbench nodes own their click targets. A drag or measurement cannot select a node.
      const layoutChanges = changes.filter((change) => change.type !== 'select')
      if (layoutChanges.length)
        nodeStore.setNodes((nodes) =>
          applyWorkbenchNodeChanges(layoutChanges, nodes, {
            shouldResizeExpandedTerminalGroups: !isTerminalGroupSelectionMode
          })
        )
    },
    [nodeStore, isTerminalGroupSelectionMode]
  )

  const select = useCallback(
    (target: NodeTarget, focus: boolean) => {
      nodeStore.selection.select(target)
      if (
        focus &&
        workbenchNodeBehaviors[target.type].focusOnSelect &&
        !(target.type === 'terminal' && isTerminalGroupSelectionMode)
      )
        focusSelectedWorkbenchNode(target.id)
    },
    [nodeStore, focusSelectedWorkbenchNode, isTerminalGroupSelectionMode]
  )

  const selectWorkbenchNode = useCallback(
    (event: MouseEvent, node: WorkbenchFlowNode) => {
      const { click } = workbenchNodeBehaviors[node.type]
      if (click === 'body' || (click === 'title' && isWorkbenchNodeTitleClick(event)))
        select(node, true)
    },
    [select]
  )

  const selectTerminalFromTitle = useCallback(
    (id: string) => select({ type: 'terminal', id }, true),
    [select]
  )
  const selectAgentFromTitle = useCallback(
    (id: string) => select({ type: 'agentConsole', id: toAgentFlowNodeId(id) }, true),
    [select]
  )
  const selectWorkbenchNodeFromShortcut = useCallback(
    (node: WorkbenchFlowNode) => select(node, false),
    [select]
  )

  const clearWorkbenchSelection = useCallback(
    (mode?: 'preserve-viewport') => {
      const selectedIds = Object.values(nodeStore.selection.get()).flat()
      const id = selectedIds.length === 1 ? selectedIds[0]! : null
      const node = id && nodeStore.getNodes().find((item) => item.id === id)
      const anchor =
        isTerminalGroupSelectionMode || (node && !workbenchNodeBehaviors[node.type].focusOnSelect)
          ? null
          : id
      nodeStore.selection.select(null)
      returnToGlobalCanvasView(anchor, mode)
    },
    [nodeStore, isTerminalGroupSelectionMode, returnToGlobalCanvasView]
  )

  return {
    clearWorkbenchSelection,
    onNodesChange,
    selectAgentFromTitle,
    selectTerminalFromTitle,
    selectWorkbenchNodeFromShortcut,
    selectWorkbenchNode
  }
}

function isWorkbenchNodeTitleClick(event: MouseEvent): boolean {
  const target = event.target
  return (
    target instanceof Element &&
    Boolean(target.closest('[data-workbench-node-title="true"]')) &&
    !target.closest('button, input, form, [role="menu"]')
  )
}
