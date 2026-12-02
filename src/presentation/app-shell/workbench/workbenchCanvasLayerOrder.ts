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
  const savedImages = new Map(
    savedOrder
      .filter((item) => item.kind === 'image')
      .map((item) => [imageFlowNodeId(item.imageId), item])
  )
  return nodeOrder.map((id) => {
    const node = byId.get(id)
    const savedImage = !node && savedImages.get(id)
    if (savedImage) return savedImage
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
