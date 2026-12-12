import type { BlockTemplateSnapshot } from '../aggregates/BlockTemplateTypes'
import { createTerminalFlowRowLayouts } from './TerminalDependencyLayout'
import { compactTerminalDefault, defaultWorkflowTerminalSize } from './TerminalExpansionSize'

// Preview, placement and frozen workspace templates resolve the same copy before
// measuring its footprint. Never rearrange the source library snapshot.
export function resolveWorkspaceTemplateLayout(
  template: BlockTemplateSnapshot
): BlockTemplateSnapshot {
  const grouped = template.type === 'combination'
  if (!grouped && !template.connections.length) return template

  const connections = template.connections.map((edge) => ({
    sourceBlockId: edge.sourceTemplateNodeId,
    targetBlockId: edge.targetTemplateNodeId
  }))
  const connected = new Set(connections.flatMap((edge) => [edge.sourceBlockId, edge.targetBlockId]))
  const nodes = template.nodes.map((node) => {
    if (!grouped && !connected.has(node.templateNodeId)) return node
    const size = compactTerminalDefault(node.size)
    return size === node.size ? node : { ...node, size }
  })
  const converted = nodes.filter((node, index) => node !== template.nodes[index])
  const mixed = connected.size > 0 && connected.size < nodes.length
  const legacy = converted.some((node) => node.isCollapsed === undefined)
  const defaultGroup =
    grouped &&
    nodes.every(
      ({ size }) =>
        size.width === defaultWorkflowTerminalSize.width &&
        size.height === defaultWorkflowTerminalSize.height
    )
  if (!defaultGroup || (!mixed && !legacy)) {
    return converted.length ? { ...template, nodes } : template
  }

  // Create the blocks in row order too. Subsequent resize and disclosure use
  // graph order, so the independent terminals must stay below the workflows.
  const ordered = [
    ...nodes.filter((node) => connected.has(node.templateNodeId)),
    ...nodes.filter((node) => !connected.has(node.templateNodeId))
  ]
  const blocks = ordered.map((node) => ({
    ...node,
    type: 'terminal' as const,
    id: node.templateNodeId
  }))
  const positions = new Map(
    createTerminalFlowRowLayouts(blocks, connections).map((layout) => [
      layout.blockId,
      layout.position
    ])
  )
  return {
    ...template,
    nodes: ordered.map((node) => ({
      ...node,
      position: positions.get(node.templateNodeId) ?? node.position
    }))
  }
}
