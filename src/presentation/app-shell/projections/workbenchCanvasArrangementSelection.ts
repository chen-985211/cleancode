import type {
  CanvasArrangementItemReference,
  CanvasArrangementSnapshot
} from '../../../contexts/canvas-arrangement/application/dto/CanvasArrangementSnapshot'
import type { BlockGraphSnapshot } from '../../../contexts/block-graph/application/dto/BlockGraphSnapshot'
import {
  canvasArrangementItemKey,
  findCanvasArrangementStack,
  resolveCanvasArrangementSelectionFromCandidates,
  type CanvasArrangementSelectionItem,
  type CanvasArrangementSelectionRect
} from '../../../contexts/canvas-arrangement/presentation/view-models/canvasArrangementSelection'
import { analyzeCanvasExecutionSelection } from '../../../shared-kernel/domain/policies/CanvasExecutionSemantics'
import { readAgentIdFromFlowNodeId } from './agentConsoleFlowNode'
import type { WorkbenchFlowNode } from '../types/workbenchFlowNode'
import { resolveWorkbenchNodeSize } from '../workbench/viewport/workbenchNodeFocusViewport'

export function resolveCanvasArrangementSelectionItems({
  arrangement,
  graph,
  nodes,
  selection
}: {
  readonly arrangement: CanvasArrangementSnapshot
  readonly graph: BlockGraphSnapshot
  readonly nodes: readonly WorkbenchFlowNode[]
  readonly selection: CanvasArrangementSelectionRect
}): CanvasArrangementSelectionItem[] {
  return resolveCanvasArrangementSelectionFromCandidates({
    arrangement,
    candidates: projectArrangementItems(analyzeMembers(readTopology(graph)), nodes),
    selection
  })
}

export function projectCanvasArrangementSelectionOntoNodes(
  nodes: WorkbenchFlowNode[],
  items: readonly CanvasArrangementSelectionItem[],
  arrangement?: CanvasArrangementSnapshot
): WorkbenchFlowNode[] {
  if (items.length === 0) return nodes

  const selectedStack = arrangement ? findCanvasArrangementStack(arrangement, items) : null
  const visibleSelectionItems = selectedStack
    ? items.filter(
        (item) =>
          item.key ===
          canvasArrangementItemKey(selectedStack.items[selectedStack.items.length - 1]!)
      )
    : items
  const selectedNodeIds = new Set(visibleSelectionItems.flatMap((item) => item.nodeIds))
  return nodes.map((node) =>
    selectedNodeIds.has(node.id)
      ? {
          ...node,
          className: [node.className, 'canvas-arrangement-node--selected'].filter(Boolean).join(' ')
        }
      : node
  )
}

type ArrangementMember = Pick<CanvasArrangementSelectionItem, 'reference' | 'nodeIds'>

export function createCanvasArrangementItemProjector() {
  let previousGraph: BlockGraphSnapshot | undefined
  let previousTopology: string | undefined
  let members: ArrangementMember[] = []
  return (graph: BlockGraphSnapshot, nodes: readonly WorkbenchFlowNode[]) => {
    if (previousGraph !== graph) {
      const topology = readTopology(graph)
      // A committed position change can also replace the immutable graph snapshot.
      const key = JSON.stringify(topology)
      if (key !== previousTopology) {
        members = analyzeMembers(topology)
        previousTopology = key
      }
      previousGraph = graph
    }
    return projectArrangementItems(members, nodes)
  }
}

function readTopology(graph: BlockGraphSnapshot) {
  const groups = graph.terminalGroups.map(({ id, memberBlockIds }) => ({ id, memberBlockIds }))
  const groupedIds = new Set(groups.flatMap((group) => group.memberBlockIds))
  const terminalIds = graph.blocks.map((block) => block.id).filter((id) => !groupedIds.has(id))
  const rootIds = new Set(terminalIds)
  const dependencies = (graph.connections ?? [])
    .filter((edge) => rootIds.has(edge.sourceBlockId) && rootIds.has(edge.targetBlockId))
    .map((edge) => ({ sourceTerminalId: edge.sourceBlockId, targetTerminalId: edge.targetBlockId }))
  return { terminalIds, dependencies, groups }
}

function analyzeMembers({
  terminalIds,
  dependencies,
  groups
}: ReturnType<typeof readTopology>): ArrangementMember[] {
  const { topLevelExecutionUnits } = analyzeCanvasExecutionSelection({
    terminals: terminalIds.map((terminalId) => ({ terminalId })),
    dependencies,
    selectedTerminalIds: terminalIds
  })
  const members = topLevelExecutionUnits.map(({ type, terminalIds }): ArrangementMember => ({
    nodeIds: terminalIds,
    reference:
      type === 'terminal'
        ? { kind: 'terminal', terminalId: terminalIds[0]! }
        : { kind: 'workflow', terminalIds }
  }))
  for (const { id } of groups) {
    members.push({ nodeIds: [id], reference: { kind: 'combination', terminalGroupId: id } })
  }
  return members
}

function projectArrangementItems(
  members: readonly ArrangementMember[],
  nodes: readonly WorkbenchFlowNode[]
): CanvasArrangementSelectionItem[] {
  const items: CanvasArrangementSelectionItem[] = []
  const nodesById = new Map(nodes.map((node) => [node.id, node]))
  for (const { reference, nodeIds } of members) {
    const item = createItem(reference, nodeIds, nodesById)
    if (item) items.push(item)
  }

  for (const node of nodes) {
    if (node.type !== 'agentConsole') continue
    const agentId = readAgentIdFromFlowNodeId(node.id)
    if (!agentId) continue
    const reference = { kind: 'agent', agentId } as const
    const item = createItem(reference, [node.id], nodesById)
    if (item) items.push(item)
  }

  return items.sort(
    (left, right) =>
      left.position.y - right.position.y ||
      left.position.x - right.position.x ||
      left.key.localeCompare(right.key)
  )
}

function createItem(
  reference: CanvasArrangementItemReference,
  nodeIds: readonly string[],
  nodesById: ReadonlyMap<string, WorkbenchFlowNode>
): CanvasArrangementSelectionItem | null {
  const itemNodes = nodeIds
    .map((nodeId) => nodesById.get(nodeId))
    .filter((node): node is WorkbenchFlowNode => Boolean(node))
  if (itemNodes.length !== nodeIds.length || itemNodes.length === 0) return null

  const left = Math.min(...itemNodes.map((node) => node.position.x))
  const top = Math.min(...itemNodes.map((node) => node.position.y))
  const right = Math.max(
    ...itemNodes.map((node) => node.position.x + resolveWorkbenchNodeSize(node).width)
  )
  const bottom = Math.max(
    ...itemNodes.map((node) => node.position.y + resolveWorkbenchNodeSize(node).height)
  )

  return {
    key: canvasArrangementItemKey(reference),
    nodeIds,
    position: { x: left, y: top },
    reference,
    size: { width: right - left, height: bottom - top }
  }
}
