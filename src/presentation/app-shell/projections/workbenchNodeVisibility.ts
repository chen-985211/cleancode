import type { WorkbenchFlowNode } from '../types/workbenchFlowNode'

export function isWorkbenchNodePresentationHidden(node: WorkbenchFlowNode): boolean {
  return Boolean(
    node.hidden ||
    (node.type === 'agentConsole' &&
      (node.data?.isRemovalPending || node.data?.objectMotion?.kind === 'delete')) ||
    node.data?.objectPresence?.phase === 'pending' ||
    (node.type === 'terminal' && node.data?.isParkedInCollapsedGroup && !node.data?.objectMotion)
  )
}
