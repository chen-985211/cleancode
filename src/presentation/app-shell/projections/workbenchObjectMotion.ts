import { defaultReduceCanvasVisualNoise } from '../app-features/settings/canvasVisualNoisePreference'
import { canvasImageDisplaySize } from '../../../contexts/canvas-image/presentation/canvasImageInteraction'
import type { Edge } from '@xyflow/react'

import { resolveNodeSize } from '../workbench/nodes/resolveNodeSize'
import type { WorkbenchFlowNode } from '../types/workbenchFlowNode'
import type {
  WorkbenchObjectMotion,
  WorkbenchObjectMotionKind
} from '../types/workbenchObjectMotion'
import type { CanvasArrangementMotionChoreography } from '../../../contexts/canvas-arrangement/presentation/motion/canvasArrangementMotion'

export type WorkbenchCanvasDetailLevel = 'compact' | 'full' | 'overview'

interface ProjectWorkbenchObjectMotionInput {
  readonly canvasArrangementMotion?: CanvasArrangementMotionChoreography | null
  readonly createMotionId: (kind: WorkbenchObjectMotionKind, nodeId: string) => string
  readonly currentNodes: readonly WorkbenchFlowNode[]
  readonly isContinuingGraph: boolean
  readonly isCanvasArrangementPending?: boolean
  readonly nextNodes: readonly WorkbenchFlowNode[]
  readonly reducedMotion: boolean
}

interface WorkbenchObjectMotionProjection {
  readonly exitingNodes: readonly WorkbenchFlowNode[]
  readonly nodes: readonly WorkbenchFlowNode[]
}

interface WorkbenchObjectFrameScheduler {
  readonly cancelFrame: (frameId: number) => void
  readonly requestFrame: (callback: FrameRequestCallback) => number
}

const compactCanvasZoom = 0.78
const overviewCanvasZoom = 0.52
// Position and scale share the same spring so adjacent cards retain their
// relative spacing instead of converging as almost full-size translucent layers.
const groupMemberCollapsedScale = 0

export function resolveWorkbenchCanvasDetailLevel(
  zoom: number,
  reduceVisualNoise = defaultReduceCanvasVisualNoise
): WorkbenchCanvasDetailLevel {
  if (!reduceVisualNoise) return 'full'
  if (!Number.isFinite(zoom) || zoom <= 0 || zoom >= compactCanvasZoom) {
    return 'full'
  }
  return zoom >= overviewCanvasZoom ? 'compact' : 'overview'
}

export function projectWorkbenchObjectMotionOntoEdges(
  edges: Edge[],
  nodes: readonly WorkbenchFlowNode[]
): Edge[] {
  return projectWorkbenchObjectMotionEdges(edges, nodes)
}

export interface WorkbenchObjectMotionEdgeProjector {
  project(edges: Edge[], nodes: readonly WorkbenchFlowNode[]): Edge[]
}

export function createWorkbenchObjectMotionEdgeProjector(): WorkbenchObjectMotionEdgeProjector {
  const projectedBySource = new WeakMap<
    Edge,
    { readonly className?: string; readonly edge: Edge }
  >()

  return {
    project: (edges, nodes) => projectWorkbenchObjectMotionEdges(edges, nodes, projectedBySource)
  }
}

function projectWorkbenchObjectMotionEdges(
  edges: Edge[],
  nodes: readonly WorkbenchFlowNode[],
  projectedBySource?: WeakMap<Edge, { readonly className?: string; readonly edge: Edge }>
): Edge[] {
  const movingNodeIds = new Set<string>()
  for (const node of nodes) {
    const kind = node.data.objectMotion?.kind
    if (
      kind === 'group-expand' ||
      kind === 'group-collapse' ||
      kind === 'canvas-arrange' ||
      kind === 'group-join' ||
      kind === 'group-leave' ||
      kind === 'group-reflow'
    ) {
      movingNodeIds.add(node.id)
    }
  }
  if (movingNodeIds.size === 0) return edges

  return edges.map((edge) => {
    const isMotionPending = movingNodeIds.has(edge.source) || movingNodeIds.has(edge.target)
    if (!isMotionPending) return edge

    const cached = projectedBySource?.get(edge)
    if (cached && cached.className === edge.className) return cached.edge

    const classNames = new Set(edge.className?.split(/\s+/).filter(Boolean) ?? [])
    if (edge.type !== 'terminalDependency') classNames.add('workbench-object-edge--motion-pending')

    const projectedEdge = {
      ...edge,
      className: [...classNames].join(' '),
      ...(edge.type === 'terminalDependency'
        ? { data: { ...edge.data, followsObjectMotion: true } }
        : {})
    }
    projectedBySource?.set(edge, { className: edge.className, edge: projectedEdge })
    return projectedEdge
  })
}

export function scheduleWorkbenchCreatedObjectFocus(
  focus: () => void,
  scheduler: WorkbenchObjectFrameScheduler = {
    cancelFrame: (frameId) => window.cancelAnimationFrame(frameId),
    requestFrame: (callback) => window.requestAnimationFrame(callback)
  }
): () => void {
  let isCancelled = false
  let presentationFrameId: number | null = null
  const projectionFrameId = scheduler.requestFrame(() => {
    if (isCancelled) return
    presentationFrameId = scheduler.requestFrame(() => {
      if (!isCancelled) focus()
    })
  })

  return () => {
    isCancelled = true
    scheduler.cancelFrame(projectionFrameId)
    if (presentationFrameId !== null) scheduler.cancelFrame(presentationFrameId)
  }
}

export function projectWorkbenchObjectMotion({
  canvasArrangementMotion = null,
  createMotionId,
  currentNodes,
  isCanvasArrangementPending = false,
  isContinuingGraph,
  nextNodes,
  reducedMotion
}: ProjectWorkbenchObjectMotionInput): WorkbenchObjectMotionProjection {
  if (!isContinuingGraph || reducedMotion) {
    return { exitingNodes: [], nodes: nextNodes }
  }

  const currentNodesById = new Map(currentNodes.map((node) => [node.id, node]))
  const nextNodesById = new Map(nextNodes.map((node) => [node.id, node]))
  const expandingMemberMotions = resolveExpandingMemberMotions(currentNodesById, nextNodes)
  const membershipMotion = resolveGroupMembershipMotion(currentNodesById, nextNodes)
  const hasTerminalDisclosureChange = nextNodes.some((node) => {
    const previous = currentNodesById.get(node.id)
    return (
      node.type === 'terminal' &&
      previous?.type === 'terminal' &&
      Boolean(node.data.block.isCollapsed) !== Boolean(previous.data.block.isCollapsed)
    )
  })
  const nodes = nextNodes.map((node) => {
    // Direct manipulation owns presentation until its commit completes. A data
    // refresh must not queue a spring back to the persisted drag-start snapshot.
    if (currentNodesById.get(node.id)?.data.isObjectMotionFrozen) return node
    if (node.type === 'terminalGroup') {
      const currentNode = currentNodesById.get(node.id)
      if (
        currentNode?.type === 'terminalGroup' &&
        currentNode.data.group.isCollapsed !== node.data.group.isCollapsed
      ) {
        return withObjectMotion(node, createGroupShellMotion(currentNode, node, createMotionId))
      }
      if (
        currentNode?.type === 'terminalGroup' &&
        (currentNode.style?.width !== node.style?.width ||
          currentNode.style?.height !== node.style?.height)
      ) {
        return withObjectMotion(node, {
          ...createObjectMotion('group-reflow', node.id, { x: 0, y: 0 }, createMotionId),
          shellRect: { from: resolveNodeRect(currentNode), to: resolveNodeRect(node) }
        })
      }
    }

    if (node.type === 'terminal' && membershipMotion.joinedMemberIds.has(node.id)) {
      const currentNode = currentNodesById.get(node.id)
      return withObjectMotion(
        node,
        createObjectMotion(
          'group-join',
          node.id,
          currentNode ? resolveOffsetFromNode(node, currentNode) : { x: 0, y: 0 },
          createMotionId
        )
      )
    }

    if (node.type === 'terminal' && membershipMotion.reflowedMemberIds.has(node.id)) {
      const currentNode = currentNodesById.get(node.id)
      if (!currentNode) return node
      const offset = resolveOffsetFromNode(node, currentNode)
      if (offset.x === 0 && offset.y === 0) return node

      return withObjectMotion(
        node,
        createObjectMotion('group-reflow', node.id, offset, createMotionId)
      )
    }

    if (node.type === 'terminal' && membershipMotion.departedMemberIds.has(node.id)) {
      const currentNode = currentNodesById.get(node.id)
      if (!currentNode) return node
      const offset = resolveOffsetFromNode(node, currentNode)
      if (offset.x === 0 && offset.y === 0) return node

      return withObjectMotion(
        node,
        createObjectMotion('group-leave', node.id, offset, createMotionId)
      )
    }

    const expandingMemberMotion = expandingMemberMotions.get(node.id)
    const currentNode = currentNodesById.get(node.id)
    if (
      (hasTerminalDisclosureChange || currentNode?.data.isObjectDragPreview) &&
      node.type === 'terminal' &&
      currentNode?.type === 'terminal'
    ) {
      const before = resolveNodeRect(currentNode),
        after = resolveNodeRect(node)
      const resized = before.width !== after.width || before.height !== after.height
      if (resized || before.x !== after.x || before.y !== after.y) {
        return withObjectMotion(node, {
          ...createObjectMotion('group-reflow', node.id, { x: 0, y: 0 }, createMotionId),
          shellRect: { from: before, to: after }
        })
      }
    }
    if (
      node.type === 'terminal' &&
      expandingMemberMotion &&
      currentNode?.type === 'terminal' &&
      (currentNode.data.objectMotion?.kind === 'group-collapse' ||
        currentNode.data.isParkedInCollapsedGroup)
    ) {
      return withObjectMotion(
        node,
        createGroupMemberMotion(
          'group-expand',
          node,
          expandingMemberMotion.origin,
          expandingMemberMotion.delayMs,
          createMotionId
        )
      )
    }

    if (currentNode && isCanvasArrangementPending) {
      const offset = resolveOffsetFromNode(node, currentNode)
      if (offset.x !== 0 || offset.y !== 0) {
        const motion = createObjectMotion('canvas-arrange', node.id, offset, createMotionId)
        const delayMs = canvasArrangementMotion?.delayByNodeId[node.id] ?? 0
        return withObjectMotion(node, {
          ...motion,
          ...(delayMs > 0 ? { delayMs } : {}),
          ...(canvasArrangementMotion?.kind === 'detach'
            ? { positionDynamics: 'drop' as const }
            : canvasArrangementMotion?.kind === 'grid'
              ? { positionDynamics: 'grid' as const }
              : {})
        })
      }
    }

    if (node.data.objectPresence?.phase === 'entering') {
      return withObjectMotion(
        node,
        createAtomicObjectCreationMotion(node, node.data.objectPresence.id)
      )
    }

    if (currentNode || node.data.objectPresence?.phase === 'pending') {
      return node
    }

    const motion = createObjectMotion(
      expandingMemberMotion ? 'group-expand' : 'create',
      node.id,
      expandingMemberMotion
        ? resolveOffsetFromOrigin(node, expandingMemberMotion.origin)
        : { x: 0, y: 0 },
      createMotionId
    )

    return withObjectMotion(
      node,
      expandingMemberMotion
        ? {
            ...motion,
            contentOpacity: { from: 0, to: 1 },
            delayMs: 0,
            opacity: { from: 0, to: 1 },
            scale: { from: groupMemberCollapsedScale, to: 1 }
          }
        : createAtomicObjectCreationMotion(node, motion.id)
    )
  })
  const collapsingMemberExits = resolveCollapsingMemberExits({
    createMotionId,
    currentNodesById,
    nextNodes,
    nextNodesById
  })
  const collapsingMemberIds = new Set(collapsingMemberExits.map((node) => node.id))
  const deletedObjectExits = resolveDeletedObjectExits({
    collapsingMemberIds,
    createMotionId,
    currentNodes,
    nextNodesById
  })

  return { exitingNodes: [...collapsingMemberExits, ...deletedObjectExits], nodes }
}

function createGroupShellMotion(
  currentNode: Extract<WorkbenchFlowNode, { readonly type: 'terminalGroup' }>,
  nextNode: Extract<WorkbenchFlowNode, { readonly type: 'terminalGroup' }>,
  createMotionId: ProjectWorkbenchObjectMotionInput['createMotionId']
): WorkbenchObjectMotion {
  const kind = nextNode.data.group.isCollapsed ? 'group-collapse' : 'group-expand'

  return {
    ...createObjectMotion(kind, nextNode.id, { x: 0, y: 0 }, createMotionId),
    contentOpacity: { from: 0, to: 1 },
    opacity: { from: 1, to: 1 },
    shellRect: { from: resolveNodeRect(currentNode), to: resolveNodeRect(nextNode) }
  }
}

function createGroupMemberMotion(
  kind: 'group-collapse' | 'group-expand',
  node: Extract<WorkbenchFlowNode, { readonly type: 'terminal' }>,
  origin: { readonly x: number; readonly y: number },
  delayMs: number,
  createMotionId: ProjectWorkbenchObjectMotionInput['createMotionId']
): WorkbenchObjectMotion {
  return {
    ...createObjectMotion(kind, node.id, resolveOffsetFromOrigin(node, origin), createMotionId),
    delayMs,
    ...(kind === 'group-expand'
      ? {
          contentOpacity: { from: 0, to: 1 },
          opacity: { from: 0, to: 1 },
          scale: { from: groupMemberCollapsedScale, to: 1 }
        }
      : { opacity: { from: 1, to: 0 }, scale: { from: 1, to: groupMemberCollapsedScale } })
  }
}

function resolveGroupMembershipMotion(
  currentNodesById: ReadonlyMap<string, WorkbenchFlowNode>,
  nextNodes: readonly WorkbenchFlowNode[]
): {
  readonly departedMemberIds: ReadonlySet<string>
  readonly joinedMemberIds: ReadonlySet<string>
  readonly reflowedMemberIds: ReadonlySet<string>
} {
  const departedMemberIds = new Set<string>()
  const joinedMemberIds = new Set<string>()
  const reflowedMemberIds = new Set<string>()

  nextNodes.forEach((node) => {
    if (node.type !== 'terminalGroup') return
    const currentNode = currentNodesById.get(node.id)
    if (currentNode?.type !== 'terminalGroup') return

    const currentMemberIds = new Set(currentNode.data.group.memberBlockIds)
    const nextMemberIds = new Set(node.data.group.memberBlockIds)
    const addedMemberIds = node.data.group.memberBlockIds.filter(
      (memberBlockId) => !currentMemberIds.has(memberBlockId)
    )
    const hasRemovedMembers = currentNode.data.group.memberBlockIds.some(
      (memberBlockId) => !nextMemberIds.has(memberBlockId)
    )
    if (addedMemberIds.length === 0 && !hasRemovedMembers) return

    addedMemberIds.forEach((memberBlockId) => joinedMemberIds.add(memberBlockId))
    currentNode.data.group.memberBlockIds.forEach((memberBlockId) => {
      if (!nextMemberIds.has(memberBlockId)) departedMemberIds.add(memberBlockId)
    })
    node.data.group.memberBlockIds.forEach((memberBlockId) => {
      if (currentMemberIds.has(memberBlockId)) reflowedMemberIds.add(memberBlockId)
    })
  })

  return { departedMemberIds, joinedMemberIds, reflowedMemberIds }
}

function resolveExpandingMemberMotions(
  currentNodesById: ReadonlyMap<string, WorkbenchFlowNode>,
  nextNodes: readonly WorkbenchFlowNode[]
): ReadonlyMap<
  string,
  { readonly delayMs: 0; readonly origin: { readonly x: number; readonly y: number } }
> {
  const motions = new Map<
    string,
    { readonly delayMs: 0; readonly origin: { readonly x: number; readonly y: number } }
  >()

  nextNodes.forEach((node) => {
    if (node.type !== 'terminalGroup' || node.data.group.isCollapsed) return
    const currentNode = currentNodesById.get(node.id)
    if (currentNode?.type !== 'terminalGroup' || !currentNode.data.group.isCollapsed) {
      return
    }

    const origin = resolveNodeCenter(currentNode)
    node.data.group.memberBlockIds.forEach((memberBlockId) =>
      motions.set(memberBlockId, {
        delayMs: 0,
        origin
      })
    )
  })

  return motions
}

function resolveCollapsingMemberExits({
  createMotionId,
  currentNodesById,
  nextNodes,
  nextNodesById
}: {
  readonly createMotionId: ProjectWorkbenchObjectMotionInput['createMotionId']
  readonly currentNodesById: ReadonlyMap<string, WorkbenchFlowNode>
  readonly nextNodes: readonly WorkbenchFlowNode[]
  readonly nextNodesById: ReadonlyMap<string, WorkbenchFlowNode>
}): WorkbenchFlowNode[] {
  const exitingNodes: WorkbenchFlowNode[] = []

  nextNodes.forEach((node) => {
    if (node.type !== 'terminalGroup' || !node.data.group.isCollapsed) return
    const currentNode = currentNodesById.get(node.id)
    if (currentNode?.type !== 'terminalGroup' || currentNode.data.group.isCollapsed) return

    const origin = resolveNodeCenter(node)
    node.data.group.memberBlockIds.forEach((memberBlockId) => {
      if (nextNodesById.has(memberBlockId)) return
      const memberNode = currentNodesById.get(memberBlockId)
      if (memberNode?.type !== 'terminal') return

      exitingNodes.push({
        ...withObjectMotion(
          memberNode,
          createGroupMemberMotion('group-collapse', memberNode, origin, 0, createMotionId)
        ),
        draggable: false,
        selectable: false
      })
    })
  })

  return exitingNodes
}

function resolveDeletedObjectExits({
  collapsingMemberIds,
  createMotionId,
  currentNodes,
  nextNodesById
}: {
  readonly collapsingMemberIds: ReadonlySet<string>
  readonly createMotionId: ProjectWorkbenchObjectMotionInput['createMotionId']
  readonly currentNodes: readonly WorkbenchFlowNode[]
  readonly nextNodesById: ReadonlyMap<string, WorkbenchFlowNode>
}): WorkbenchFlowNode[] {
  return currentNodes.flatMap((node): WorkbenchFlowNode[] => {
    if (node.type !== 'terminal' && node.type !== 'agentConsole') return []
    if (nextNodesById.has(node.id) || collapsingMemberIds.has(node.id)) return []
    if (
      node.type === 'terminal' &&
      (node.data.isParkedInCollapsedGroup || node.data.objectMotion?.kind === 'group-collapse')
    ) {
      return []
    }
    if (node.data.objectMotion?.kind === 'delete') return [node]

    const objectMotion: WorkbenchObjectMotion = {
      ...createObjectMotion('delete', node.id, { x: 0, y: 0 }, createMotionId),
      scale: { from: 1, to: 0 }
    }

    return [
      {
        ...node,
        draggable: false,
        selectable: false,
        selected: false,
        data: {
          ...node.data,
          isContextSelected: false,
          isSelected: false,
          objectMotion
        }
      } as WorkbenchFlowNode
    ]
  })
}

function createObjectMotion(
  kind: WorkbenchObjectMotionKind,
  nodeId: string,
  offset: WorkbenchObjectMotion['offset'],
  createMotionId: ProjectWorkbenchObjectMotionInput['createMotionId']
): WorkbenchObjectMotion {
  return { id: createMotionId(kind, nodeId), kind, offset }
}

function createAtomicObjectCreationMotion(
  node: WorkbenchFlowNode,
  id: string
): WorkbenchObjectMotion {
  const motion: WorkbenchObjectMotion = { id, kind: 'create', offset: { x: 0, y: 0 } }

  return node.type === 'terminalGroup' ? motion : { ...motion, scale: { from: 0, to: 1 } }
}

function withObjectMotion(
  node: WorkbenchFlowNode,
  objectMotion: WorkbenchObjectMotion
): WorkbenchFlowNode {
  return {
    ...node,
    data: { ...node.data, objectMotion }
  } as WorkbenchFlowNode
}

function resolveOffsetFromOrigin(
  node: WorkbenchFlowNode,
  origin: { readonly x: number; readonly y: number }
): { readonly x: number; readonly y: number } {
  const center = resolveNodeCenter(node)
  return { x: origin.x - center.x, y: origin.y - center.y }
}

function resolveOffsetFromNode(
  node: WorkbenchFlowNode,
  currentNode: WorkbenchFlowNode
): { readonly x: number; readonly y: number } {
  return resolveOffsetFromOrigin(node, resolveNodeCenter(currentNode))
}

function resolveNodeCenter(node: WorkbenchFlowNode): { readonly x: number; readonly y: number } {
  const rect = resolveNodeRect(node)
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

function resolveNodeRect(node: WorkbenchFlowNode): {
  readonly height: number
  readonly width: number
  readonly x: number
  readonly y: number
} {
  const fallbackSize =
    node.type === 'terminal'
      ? node.data.block.size
      : node.type === 'terminalGroup'
        ? node.data.group.size
        : node.type === 'agentConsole'
          ? node.data.agent.layout.size
          : node.type === 'diagram'
            ? node.data.scene.size
            : canvasImageDisplaySize(node.data.image)
  const width = resolveNodeSize(node.style?.width, node.measured?.width ?? fallbackSize.width)
  const height = resolveNodeSize(node.style?.height, node.measured?.height ?? fallbackSize.height)

  return { height, width, x: node.position.x, y: node.position.y }
}
