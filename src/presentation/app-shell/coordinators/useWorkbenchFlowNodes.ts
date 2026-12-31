import type { ChangeAgentMcpCapability } from '../types/agentConsoleFlowNode'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type Dispatch,
  type SetStateAction
} from 'react'
import type { WorkspaceAgentSnapshot } from '../../../contexts/agent/application/dto/WorkspaceAgentSnapshot'
import type { AgentGraphUpdatedEvent } from '../../../contexts/agent/application/dto/AgentSessionProtocol'
import type { TerminalWorkflowNodeState } from '../../../contexts/run/presentation/view-models/TerminalPresentationTypes'

import { isAgentRemovalPending, type AgentRemoval } from '../projections/agentRemoval'
import { createAgentConsoleFlowNode } from '../projections/agentConsoleFlowNode'
import { createAgentApprovalNodeIntents } from '../projections/agentApprovalPresentation'
import { createTerminalFlowNodes } from '../projections/terminalFlowNodes'
import type { AgentConsoleFlowNode } from '../types/agentConsoleFlowNode'
import type { WorkbenchFlowNode } from '../types/workbenchFlowNode'
import type { WorkbenchNodeLayoutInput } from '../types/workbenchNodeLayout'
import type { WorkbenchObjectMotion } from '../types/workbenchObjectMotion'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'
import type { TerminalViewState } from '../../../contexts/run/presentation/view-models/TerminalPresentationTypes'
import type { AgentToolApprovalController } from '../workbench/nodes/agent/agentToolApprovalTypes'
import type { TerminalWorkflowBuildPresentation } from './useTerminalWorkflowBuildChoreography'
import { projectWorkbenchObjectMotion } from '../projections/workbenchObjectMotion'
import { prefersReducedMotion } from '../workbench/viewport/workbenchViewportMotion'
import type { CanvasArrangementMotionChoreography } from '../../../contexts/canvas-arrangement/presentation/motion/canvasArrangementMotion'
import {
  createTerminalStateStore,
  type TerminalStateStore
} from '../../../contexts/run/presentation/view-models/terminalStateStore'
import { refreshWorkbenchNodeSource } from '../projections/refreshWorkbenchNodeSource'

type TerminalFlowNodeHandlers = Parameters<typeof createTerminalFlowNodes>[0]['handlers']

interface UseWorkbenchFlowNodesInput {
  readonly setNodeTemplates?: (nodes: readonly WorkbenchFlowNode[]) => void
  readonly canvasArrangementMotion?: CanvasArrangementMotionChoreography | null
  readonly agentToolApprovals: AgentToolApprovalController
  readonly currentWorkbench: WorkbenchSnapshot | null
  readonly currentWorkspace: WorkbenchSnapshot['project']['workspaces'][number] | undefined
  readonly graph: WorkbenchSnapshot['graph'] | null
  readonly handlers: TerminalFlowNodeHandlers
  readonly hoveredTerminalBlockId: string | null
  readonly selectedAgentId: string | null
  readonly editingTerminalGroupId: string | null
  readonly isTerminalGroupSelectionMode: boolean
  readonly selectedTerminalBlockIds: readonly string[]
  readonly selectedTerminalGroupId: string | null
  readonly selectedUngroupedTerminalBlockIds?: readonly string[]
  readonly protectedLayoutNodeIds: ReadonlySet<string>
  readonly onAgentGraphUpdated: (event: AgentGraphUpdatedEvent) => void
  readonly setNodes: Dispatch<SetStateAction<WorkbenchFlowNode[]>>
  readonly terminalStates?: Record<string, TerminalViewState>
  readonly terminalStateStore?: TerminalStateStore
  readonly activeWorkflowRunIdByRootBlockId?: Readonly<Record<string, string>>
  readonly stoppingWorkflowRunIds?: readonly string[]
  readonly launchCommandEditRequest?: {
    readonly blockId: string
    readonly requestId: number
  } | null
  readonly workflowNodeStates?: Readonly<Record<string, TerminalWorkflowNodeState>>
  readonly terminalWorkflowBuildPresentation?: TerminalWorkflowBuildPresentation | null
  readonly pendingAgentRemovals?: readonly AgentRemoval[]
  readonly onRemoveAgent: (agent: WorkspaceAgentSnapshot) => Promise<void>
  readonly onMcpCapabilityChange: ChangeAgentMcpCapability
  readonly onRenameAgent: (agent: WorkspaceAgentSnapshot, name: string) => Promise<void>
  readonly onResizeAgent: (
    agent: WorkspaceAgentSnapshot,
    layout: WorkbenchNodeLayoutInput
  ) => Promise<void>
  readonly onSelectAgent: (agentId: string) => void
}

export function useWorkbenchFlowNodes({
  setNodeTemplates,
  canvasArrangementMotion = null,
  agentToolApprovals,
  currentWorkbench,
  currentWorkspace,
  graph,
  handlers,
  hoveredTerminalBlockId,
  selectedAgentId,
  editingTerminalGroupId,
  isTerminalGroupSelectionMode,
  selectedTerminalBlockIds,
  selectedTerminalGroupId,
  protectedLayoutNodeIds,
  onAgentGraphUpdated,
  setNodes,
  terminalStates = {},
  terminalStateStore: providedTerminalStateStore,
  activeWorkflowRunIdByRootBlockId,
  stoppingWorkflowRunIds,
  launchCommandEditRequest,
  workflowNodeStates,
  terminalWorkflowBuildPresentation,
  pendingAgentRemovals,
  onRemoveAgent,
  onMcpCapabilityChange,
  onRenameAgent,
  onResizeAgent,
  onSelectAgent
}: UseWorkbenchFlowNodesInput): WorkbenchFlowNode[] {
  const previousGraphKeyRef = useRef<string | null>(null)
  const activeObjectEntrancesRef = useRef(new Map<string, WorkbenchObjectMotion>())
  const exitingObjectNodesRef = useRef(new Map<string, WorkbenchFlowNode>())
  const parkedCollapsedMemberNodesRef = useRef(new Map<string, WorkbenchFlowNode>())
  const nextObjectMotionIdRef = useRef(1)
  const fallbackTerminalStateStoreRef = useRef<TerminalStateStore | null>(null)
  fallbackTerminalStateStoreRef.current ??= createTerminalStateStore(terminalStates)
  const terminalStateStore = providedTerminalStateStore ?? fallbackTerminalStateStoreRef.current
  const fallbackTerminalStates = providedTerminalStateStore ? null : terminalStates

  useLayoutEffect(() => {
    if (fallbackTerminalStates) terminalStateStore.replaceStates(fallbackTerminalStates)
  }, [fallbackTerminalStates, terminalStateStore])

  const completeObjectMotion = useCallback(
    (nodeId: string, motionId: string): void => {
      const activeEntrance = activeObjectEntrancesRef.current.get(nodeId)
      if (activeEntrance?.id === motionId) {
        activeObjectEntrancesRef.current.delete(nodeId)
        setNodes((nodes) =>
          nodes.map((node): WorkbenchFlowNode => {
            if (node.id !== nodeId || node.data.objectMotion?.id !== motionId) return node
            return {
              ...node,
              data: {
                ...node.data,
                objectMotion: undefined,
                onObjectMotionComplete: undefined
              }
            } as WorkbenchFlowNode
          })
        )
        return
      }

      const exitingNode = exitingObjectNodesRef.current.get(nodeId)
      if (exitingNode?.data.objectMotion?.id !== motionId) return

      exitingObjectNodesRef.current.delete(nodeId)
      if (exitingNode.type === 'agentConsole' && exitingNode.data.isRemovalPending) {
        setNodes((nodes) =>
          nodes.map((node) =>
            node.type === 'agentConsole' && node.data.objectMotion?.id === motionId
              ? parkRemovingAgent(node)
              : node
          )
        )
        return
      }
      if (
        exitingNode.data.objectMotion.kind === 'group-collapse' &&
        exitingNode.type === 'terminal'
      ) {
        const parkedNode = parkCollapsedTerminalNode(exitingNode)
        parkedCollapsedMemberNodesRef.current.set(nodeId, parkedNode)
        setNodes((nodes) =>
          nodes.map((node) =>
            node.id === nodeId && node.data.objectMotion?.id === motionId ? parkedNode : node
          )
        )
        return
      }

      setNodes((nodes) =>
        nodes.filter((node) => node.id !== nodeId || node.data.objectMotion?.id !== motionId)
      )
    },
    [setNodes]
  )

  useLayoutEffect(() => {
    setNodes((currentNodes) =>
      projectAgentApprovalsOntoNodes(currentNodes, agentToolApprovals, graph)
    )
  }, [agentToolApprovals, graph, setNodes])

  // Compute the destination once for both the first canvas render and the store handoff.
  const source = useMemo(() => {
    const terminalNodeTemplates = createTerminalFlowNodes({
      approvalNodeIntents: createAgentApprovalNodeIntents(agentToolApprovals.approvals, graph),
      graph,
      handlers,
      hoveredTerminalBlockId,
      activeWorkflowRunIdByRootBlockId,
      stoppingWorkflowRunIds,
      launchCommandEditRequest,
      editingTerminalGroupId,
      selectedTerminalBlockIds,
      selectedTerminalGroupId,
      terminalStateStore,
      includeCollapsedMembers: true,
      workflowBuildPresentation: terminalWorkflowBuildPresentation,
      workflowNodeStates
    })
    const collapsedGraphMemberIds = new Set(
      (graph?.terminalGroups ?? [])
        .filter((group) => group.isCollapsed)
        .flatMap((group) => group.memberBlockIds)
    )
    const terminalNodes = terminalNodeTemplates.filter(
      (node) => node.type !== 'terminal' || !collapsedGraphMemberIds.has(node.id)
    )
    const agents = resolveWorkspaceAgents(currentWorkbench)
    const available = pendingAgentRemovals?.length
      ? agents.filter((agent) => !isAgentRemovalPending(pendingAgentRemovals, agent))
      : agents
    const nextNodes = [
      ...available.map((agent) =>
        createAgentConsoleFlowNode({
          agent,
          approvalController: agentToolApprovals,
          currentWorkbench,
          currentWorkspace: currentWorkspace ?? null,
          isSelected: selectedAgentId === agent.agentId,
          onGraphUpdated: onAgentGraphUpdated,
          onMcpCapabilityChange,
          onRemove: onRemoveAgent,
          onRename: onRenameAgent,
          onResize: onResizeAgent,
          onSelect: onSelectAgent
        })
      ),
      ...terminalNodes
    ]
    return {
      terminalNodeTemplates,
      nextNodes: nextNodes.filter(
        ({ data }) =>
          data.identity.projectId === graph?.projectId &&
          data.identity.workspaceId === graph.workspaceId
      )
    }
  }, [
    agentToolApprovals,
    currentWorkbench,
    currentWorkspace,
    graph,
    handlers,
    hoveredTerminalBlockId,
    activeWorkflowRunIdByRootBlockId,
    stoppingWorkflowRunIds,
    launchCommandEditRequest,
    selectedAgentId,
    editingTerminalGroupId,
    isTerminalGroupSelectionMode,
    selectedTerminalBlockIds,
    selectedTerminalGroupId,
    onAgentGraphUpdated,
    terminalStateStore,
    workflowNodeStates,
    terminalWorkflowBuildPresentation,
    pendingAgentRemovals,
    onRemoveAgent,
    onMcpCapabilityChange,
    onRenameAgent,
    onResizeAgent,
    onSelectAgent
  ])

  useEffect(() => {
    const graphKey = graph ? JSON.stringify([graph.projectId, graph.workspaceId, graph.id]) : null
    const isContinuingGraph = previousGraphKeyRef.current === graphKey
    previousGraphKeyRef.current = graphKey

    const { terminalNodeTemplates, nextNodes } = source
    setNodeTemplates?.(terminalNodeTemplates)
    if (!isContinuingGraph) {
      activeObjectEntrancesRef.current.clear()
      exitingObjectNodesRef.current.clear()
      parkedCollapsedMemberNodesRef.current.clear()
    }

    const projectWorkspace = (currentNodes: WorkbenchFlowNode[]) => {
      if (isContinuingGraph) {
        const terminalTemplatesById = new Map(
          terminalNodeTemplates
            .filter((node) => node.type === 'terminal')
            .map((node) => [node.id, node])
        )
        parkedCollapsedMemberNodesRef.current.forEach((_parkedNode, nodeId) => {
          const template = terminalTemplatesById.get(nodeId)
          if (template) {
            parkedCollapsedMemberNodesRef.current.set(nodeId, parkCollapsedTerminalNode(template))
          }
        })
      }

      const reducedMotion = prefersReducedMotion()
      const parkedAgents: AgentConsoleFlowNode[] = []
      const visibleNodes = currentNodes.filter((node) => {
        if (node.type !== 'agentConsole') return true
        const parked = node.data.isRemovalPending && !node.data.objectMotion
        if (!parked && !reducedMotion) return true
        if (isContinuingGraph && isAgentRemovalPending(pendingAgentRemovals, node.data.agent))
          parkedAgents.push(parked ? node : parkRemovingAgent(node))
        return false
      })
      const motionProjection = projectWorkbenchObjectMotion({
        canvasArrangementMotion,
        createMotionId: (kind, nodeId) => {
          const motionId = `workbench-object-motion-${nextObjectMotionIdRef.current}-${kind}-${nodeId}`
          nextObjectMotionIdRef.current += 1
          return motionId
        },
        currentNodes: visibleNodes,
        isCanvasArrangementPending: canvasArrangementMotion !== null,
        isContinuingGraph,
        nextNodes,
        reducedMotion
      })
      motionProjection.nodes.forEach((node) => {
        if (node.data.objectMotion) {
          activeObjectEntrancesRef.current.set(node.id, node.data.objectMotion)
        }
      })
      const projectedNodeIds = new Set(motionProjection.nodes.map((node) => node.id))
      activeObjectEntrancesRef.current.forEach((_motion, nodeId) => {
        if (!projectedNodeIds.has(nodeId)) activeObjectEntrancesRef.current.delete(nodeId)
      })
      projectedNodeIds.forEach((nodeId) => exitingObjectNodesRef.current.delete(nodeId))
      projectedNodeIds.forEach((nodeId) => parkedCollapsedMemberNodesRef.current.delete(nodeId))
      const collapsedMemberIds = new Set(
        motionProjection.nodes
          .filter((node) => node.type === 'terminalGroup' && node.data.group.isCollapsed)
          .flatMap((node) => (node.type === 'terminalGroup' ? node.data.group.memberBlockIds : []))
      )
      parkedCollapsedMemberNodesRef.current.forEach((_node, nodeId) => {
        if (!collapsedMemberIds.has(nodeId)) parkedCollapsedMemberNodesRef.current.delete(nodeId)
      })
      motionProjection.exitingNodes.forEach((node) => {
        if (
          node.type === 'terminal' &&
          collapsedMemberIds.has(node.id) &&
          node.data.objectMotion?.kind !== 'group-collapse'
        ) {
          parkedCollapsedMemberNodesRef.current.set(node.id, parkCollapsedTerminalNode(node))
          return
        }
        exitingObjectNodesRef.current.set(node.id, {
          ...node,
          data: {
            ...node.data,
            ...(node.type === 'agentConsole'
              ? { isRemovalPending: isAgentRemovalPending(pendingAgentRemovals, node.data.agent) }
              : {}),
            onObjectMotionComplete: (motionId) => completeObjectMotion(node.id, motionId)
          }
        } as WorkbenchFlowNode)
      })
      const nodesWithEntrances = motionProjection.nodes.map((node): WorkbenchFlowNode => {
        if (protectedLayoutNodeIds.has(node.id)) {
          activeObjectEntrancesRef.current.delete(node.id)
          return node
        }
        const objectMotion = activeObjectEntrancesRef.current.get(node.id)
        if (!objectMotion) return node

        return {
          ...node,
          data: {
            ...node.data,
            objectMotion,
            onObjectMotionComplete: (motionId) => completeObjectMotion(node.id, motionId)
          }
        } as WorkbenchFlowNode
      })
      const nodesWithExits = [
        ...nodesWithEntrances,
        ...exitingObjectNodesRef.current.values(),
        ...parkedAgents,
        ...parkedCollapsedMemberNodesRef.current.values()
      ]

      // Keep retained members in graph order while collapsed. Appending them as
      // exits would move existing WebGL canvases on both collapse and expansion.
      if (isContinuingGraph) {
        const graphOrder = new Map(
          [
            ...nextNodes.filter((node) => node.type === 'agentConsole'),
            ...terminalNodeTemplates
          ].map((node, index) => [node.id, index])
        )
        nodesWithExits.sort(
          (left, right) =>
            (graphOrder.get(left.id) ?? graphOrder.size) -
            (graphOrder.get(right.id) ?? graphOrder.size)
        )
      }

      return nodesWithExits
    }
    setNodes((nodes) =>
      !isContinuingGraph && !nodes.length
        ? nextNodes
        : refreshWorkbenchNodeSource(nodes, graph, 'workbench', projectWorkspace, {
            preserveLayout: isContinuingGraph,
            protectedNodeIds: protectedLayoutNodeIds
          })
    )
  }, [
    source,
    pendingAgentRemovals,
    setNodeTemplates,
    canvasArrangementMotion,
    completeObjectMotion,
    graph,
    protectedLayoutNodeIds,
    setNodes
  ])

  return source.nextNodes
}

function parkCollapsedTerminalNode(node: WorkbenchFlowNode): WorkbenchFlowNode {
  if (node.type !== 'terminal') return node

  return {
    ...node,
    draggable: false,
    selected: false,
    data: {
      ...node.data,
      isParkedInCollapsedGroup: true,
      isSelected: false,
      objectMotion: undefined,
      onObjectMotionComplete: undefined
    }
  }
}

function projectAgentApprovalsOntoNodes(
  nodes: WorkbenchFlowNode[],
  approvalController: AgentToolApprovalController,
  graph: WorkbenchSnapshot['graph'] | null
): WorkbenchFlowNode[] {
  const approvalNodeIntents = createAgentApprovalNodeIntents(approvalController.approvals, graph)
  let didChange = false
  const nextNodes = nodes.map((node): WorkbenchFlowNode => {
    if (node.type === 'agentConsole') {
      if (node.data.approvalController === approvalController) return node
      didChange = true
      return { ...node, data: { ...node.data, approvalController } }
    }

    const approvalIntent = approvalNodeIntents.get(node.id)

    if (node.data.approvalIntent === approvalIntent) return node
    didChange = true
    return { ...node, data: { ...node.data, approvalIntent } } as WorkbenchFlowNode
  })

  return didChange ? nextNodes : nodes
}

function resolveWorkspaceAgents(
  workbench: WorkbenchSnapshot | null
): readonly WorkspaceAgentSnapshot[] {
  return workbench?.agents ?? []
}

// Retain the original terminal attachment until deletion settles. It must not
// handle input, cover another node or need a new session if removal fails.
function parkRemovingAgent(node: AgentConsoleFlowNode): AgentConsoleFlowNode {
  return {
    ...node,
    style: { ...node.style, visibility: 'hidden', pointerEvents: 'none' },
    draggable: false,
    selected: false,
    focusable: false,
    data: {
      ...node.data,
      isRemovalPending: true,
      isContextSelected: false,
      objectMotion: undefined,
      onObjectMotionComplete: undefined
    }
  }
}
