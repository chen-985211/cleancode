import type { CanvasObjectIdentity } from '../../../shared-kernel/domain/value-objects/CanvasObjectIdentity'
import type { WorkbenchFlowNode } from '../types/workbenchFlowNode'
import {
  workbenchNodeBehaviors,
  type WorkbenchNodeSource
} from '../workbench/nodes/workbenchNodeBehavior'
import { reconcileWorkbenchNodeProjection } from './workbenchNodeProjectionReconciler'
import { preserveWorkbenchNodeTransientLayout } from './preserveWorkbenchNodeTransientLayout'

type WorkspaceScope = Pick<CanvasObjectIdentity, 'projectId' | 'workspaceId'>
export type WorkbenchSourceProjection = (previous: WorkbenchFlowNode[]) => WorkbenchFlowNode[]

function belongsToWorkspace(node: WorkbenchFlowNode, scope: WorkspaceScope | null) {
  return (
    scope !== null &&
    node.data.identity.projectId === scope.projectId &&
    node.data.identity.workspaceId === scope.workspaceId
  )
}

export function clearWorkbenchNodeSource(
  nodes: WorkbenchFlowNode[],
  scope: WorkspaceScope,
  source: WorkbenchNodeSource
) {
  return nodes.filter(
    (node) =>
      workbenchNodeBehaviors[node.type].source !== source || !belongsToWorkspace(node, scope)
  )
}

/** Each feed replaces only its own nodes. A workspace change drops every old projection. */
export function refreshWorkbenchNodeSource(
  current: WorkbenchFlowNode[],
  scope: WorkspaceScope | null,
  source: WorkbenchNodeSource,
  project: WorkbenchSourceProjection,
  {
    preserveLayout = true,
    protectedNodeIds
  }: {
    preserveLayout?: boolean
    protectedNodeIds?: ReadonlySet<string>
  } = {}
): WorkbenchFlowNode[] {
  const peers: WorkbenchFlowNode[] = []
  const previous: WorkbenchFlowNode[] = []
  let insertionIndex: number | undefined
  for (const node of current) {
    if (!belongsToWorkspace(node, scope)) continue
    if (workbenchNodeBehaviors[node.type].source === source) {
      insertionIndex ??= peers.length
      previous.push(node)
    } else {
      peers.push(node)
    }
  }
  const next = project(previous).filter(
    (node) => belongsToWorkspace(node, scope) && workbenchNodeBehaviors[node.type].source === source
  )
  const projected = preserveLayout
    ? preserveWorkbenchNodeTransientLayout(next, previous, protectedNodeIds)
    : next
  const at = insertionIndex ?? peers.length
  return reconcileWorkbenchNodeProjection(
    [...peers.slice(0, at), ...projected, ...peers.slice(at)],
    current
  )
}
