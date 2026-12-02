import type { NodeChange } from '@xyflow/react'

import type { WorkbenchFlowNode } from '../../types/workbenchFlowNode'

export function isolateWorkbenchNodeDragChanges(
  changes: NodeChange<WorkbenchFlowNode>[],
  activeDraggedNode: WorkbenchFlowNode | null,
  nodes: readonly WorkbenchFlowNode[]
): NodeChange<WorkbenchFlowNode>[] {
  if (!activeDraggedNode) return changes

  return changes.filter((change) => {
    if (change.type !== 'position' || change.id === activeDraggedNode.id) {
      return true
    }

    // Inside a workflow or combination, a terminal title grabs just that terminal.
    // Independent terminals retain intentional multi-selection / stack dragging.
    if (
      activeDraggedNode.type === 'terminal' &&
      activeDraggedNode.data.isIndependentCanvasTerminal !== false
    ) {
      const companion = nodes.find((node) => node.id === change.id)
      return companion?.type === 'terminal' || companion?.type === 'terminalGroup'
    }
    return false
  })
}
