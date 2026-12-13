import type { CanvasLayerItemReference } from '../../../contexts/canvas-arrangement/application/dto/CanvasArrangementSnapshot'
import type { BlockGraphSnapshot } from '../../../contexts/block-graph/application/dto/BlockGraphSnapshot'
import { toAgentFlowNodeId, readAgentIdFromFlowNodeId } from '../projections/agentConsoleFlowNode'
import type { WorkbenchFlowNode } from '../types/workbenchFlowNode'
import { imageFlowNodeId } from './nodes/image/workbenchImageNodes'

export function restoreCanvasLayerNodeOrder(
  items: readonly CanvasLayerItemReference[] = []
): string[] {
  return items.map((item) => {
    switch (item.kind) {
      case 'diagram':
        return item.diagramId
      case 'image':
        return imageFlowNodeId(item.imageId)
      case 'agent':
        return toAgentFlowNodeId(item.agentId)
      case 'combination':
        return item.terminalGroupId
      case 'terminal':
        return item.terminalId
    }
  })
}

export function projectCanvasLayerReferences(
  nodeOrder: readonly string[],
  nodes: readonly WorkbenchFlowNode[],
  graph: BlockGraphSnapshot | null,
  savedOrder: readonly CanvasLayerItemReference[] = []
): CanvasLayerItemReference[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const groupIds = new Set(graph?.terminalGroups.map((group) => group.id))
  const savedAssets = new Map(
    savedOrder
      .filter((item) => item.kind === 'image' || item.kind === 'diagram')
      .map((item) => [
        item.kind === 'diagram' ? item.diagramId : imageFlowNodeId(item.imageId),
        item
      ])
  )
  return nodeOrder.map((id) => {
    const node = byId.get(id)
    const savedAsset = !node && savedAssets.get(id)
    if (savedAsset) return savedAsset
    if (node?.type === 'diagram') return { kind: 'diagram', diagramId: node.id }
    if (node?.type === 'image') return { kind: 'image', imageId: node.data.identity.objectId }
    if (node?.type === 'agentConsole') {
      return { kind: 'agent', agentId: readAgentIdFromFlowNodeId(id)! }
    }
    if (node?.type === 'terminalGroup' || groupIds.has(id)) {
      return { kind: 'combination', terminalGroupId: id }
    }
    return { kind: 'terminal', terminalId: id }
  })
}
