import type { NodeChange } from '@xyflow/react'
import { useCallback, type Dispatch, type MouseEvent, type SetStateAction } from 'react'

import {
  readAgentIdFromFlowNodeId,
  toAgentFlowNodeId
} from '../../projections/agentConsoleFlowNode'
import { applyWorkbenchNodeChanges } from './applyWorkbenchNodeChanges'
import { selectWorkbenchImage } from './image/workbenchImageNodes'
import type { WorkbenchFlowNode } from '../../types/workbenchFlowNode'

export function useWorkbenchNodeSelection({
  focusSelectedWorkbenchNode,
  isTerminalGroupSelectionMode,
  returnToGlobalCanvasView,
  selectTerminalBlock,
  selectTerminalGroup,
  selectedAgentId,
  selectedTerminalBlockIds,
  selectedTerminalGroupId,
  setNodes,
  setSelectedAgentId,
  setSelectedTerminalBlockIds,
  setSelectedTerminalGroupId
}: {
  readonly focusSelectedWorkbenchNode: (nodeId: string) => void
  readonly isTerminalGroupSelectionMode: boolean
  readonly returnToGlobalCanvasView: (
    anchorNodeId: string | null,
    mode?: 'preserve-viewport'
  ) => void
  readonly selectTerminalBlock: (blockId: string, additive: boolean) => void
  readonly selectTerminalGroup: (groupId: string) => void
  readonly selectedAgentId: string | null
  readonly selectedTerminalBlockIds: readonly string[]
  readonly selectedTerminalGroupId: string | null
  readonly setNodes: Dispatch<SetStateAction<WorkbenchFlowNode[]>>
  readonly setSelectedAgentId: Dispatch<SetStateAction<string | null>>
  readonly setSelectedTerminalBlockIds: Dispatch<SetStateAction<string[]>>
  readonly setSelectedTerminalGroupId: Dispatch<SetStateAction<string | null>>
}) {
  const onNodesChange = useCallback(
    (changes: NodeChange<WorkbenchFlowNode>[]) => {
      const agentSelectionChange = changes.find(
        (change) => change.type === 'select' && readAgentIdFromFlowNodeId(change.id)
      )

      if (agentSelectionChange?.type === 'select') {
        const agentId = readAgentIdFromFlowNodeId(agentSelectionChange.id)
        setSelectedAgentId(agentSelectionChange.selected ? agentId : null)
      }

      setNodes((currentNodes) =>
        applyWorkbenchNodeChanges(
          changes.filter((change) => change.type !== 'select' || !change.id.startsWith('image:')),
          currentNodes,
          {
            shouldResizeExpandedTerminalGroups: !isTerminalGroupSelectionMode
          }
        )
      )
    },
    [isTerminalGroupSelectionMode, setNodes, setSelectedAgentId]
  )

  const selectImage = useCallback(
    (id: string | null) => {
      setNodes((nodes) => selectWorkbenchImage(nodes, id))
      if (id !== null) {
        setSelectedAgentId(null)
        setSelectedTerminalBlockIds([])
        setSelectedTerminalGroupId(null)
      }
    },
    [setNodes, setSelectedAgentId, setSelectedTerminalBlockIds, setSelectedTerminalGroupId]
  )

  const selectWorkbenchNode = useCallback(
    (event: MouseEvent, node: WorkbenchFlowNode) => {
      selectImage(node.type === 'image' ? node.id : null)
      if (node.type !== 'terminalGroup' || !isWorkbenchNodeTitleClick(event)) return

      setSelectedAgentId(null)
      selectTerminalGroup(node.id)
      focusSelectedWorkbenchNode(node.id)
    },
    [focusSelectedWorkbenchNode, selectTerminalGroup, setSelectedAgentId, selectImage]
  )

  const selectAgent = useCallback(
    (agentId: string, shouldFocus: boolean) => {
      selectImage(null)
      setSelectedAgentId(agentId)
      setSelectedTerminalBlockIds([])
      setSelectedTerminalGroupId(null)
      if (shouldFocus) focusSelectedWorkbenchNode(toAgentFlowNodeId(agentId))
    },
    [
      selectImage,
      focusSelectedWorkbenchNode,
      setSelectedAgentId,
      setSelectedTerminalBlockIds,
      setSelectedTerminalGroupId
    ]
  )
  const selectAgentFromTitle = useCallback(
    (agentId: string) => selectAgent(agentId, true),
    [selectAgent]
  )

  const selectTerminal = useCallback(
    (blockId: string, shouldFocus: boolean) => {
      selectImage(null)
      setSelectedAgentId(null)
      setSelectedTerminalGroupId(null)
      selectTerminalBlock(blockId, false)
      if (shouldFocus && !isTerminalGroupSelectionMode) {
        focusSelectedWorkbenchNode(blockId)
      }
    },
    [
      focusSelectedWorkbenchNode,
      isTerminalGroupSelectionMode,
      selectTerminalBlock,
      selectImage,
      setSelectedAgentId,
      setSelectedTerminalGroupId
    ]
  )
  const selectTerminalFromTitle = useCallback(
    (blockId: string) => selectTerminal(blockId, true),
    [selectTerminal]
  )

  const selectWorkbenchNodeFromShortcut = useCallback(
    (node: WorkbenchFlowNode) => {
      if (node.type === 'image') {
        selectImage(node.id)
        return
      }
      if (node.type === 'terminal') {
        selectTerminal(node.id, false)
        return
      }

      if (node.type === 'terminalGroup') {
        selectImage(null)
        setSelectedAgentId(null)
        selectTerminalGroup(node.id)
        return
      }

      const agentId = readAgentIdFromFlowNodeId(node.id)
      if (agentId) {
        selectAgent(agentId, false)
      }
    },
    [selectAgent, selectImage, selectTerminal, selectTerminalGroup, setSelectedAgentId]
  )

  const clearWorkbenchSelection = useCallback(
    (mode?: 'preserve-viewport') => {
      selectImage(null)
      const anchorNodeId = resolveWorkbenchSelectionAnchorNodeId({
        isTerminalGroupSelectionMode,
        selectedAgentId,
        selectedTerminalBlockIds,
        selectedTerminalGroupId
      })
      setSelectedAgentId(null)
      setSelectedTerminalBlockIds([])
      setSelectedTerminalGroupId(null)
      returnToGlobalCanvasView(anchorNodeId, mode)
    },
    [
      isTerminalGroupSelectionMode,
      returnToGlobalCanvasView,
      selectImage,
      selectedAgentId,
      selectedTerminalBlockIds,
      selectedTerminalGroupId,
      setSelectedAgentId,
      setSelectedTerminalBlockIds,
      setSelectedTerminalGroupId
    ]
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

function resolveWorkbenchSelectionAnchorNodeId({
  isTerminalGroupSelectionMode,
  selectedAgentId,
  selectedTerminalBlockIds,
  selectedTerminalGroupId
}: {
  readonly isTerminalGroupSelectionMode: boolean
  readonly selectedAgentId: string | null
  readonly selectedTerminalBlockIds: readonly string[]
  readonly selectedTerminalGroupId: string | null
}): string | null {
  if (isTerminalGroupSelectionMode || selectedTerminalBlockIds.length > 1) return null
  if (selectedAgentId) return toAgentFlowNodeId(selectedAgentId)
  return selectedTerminalGroupId ?? selectedTerminalBlockIds[0] ?? null
}

function isWorkbenchNodeTitleClick(event: MouseEvent): boolean {
  const target = event.target

  return (
    target instanceof Element &&
    Boolean(target.closest('[data-workbench-node-title="true"]')) &&
    !target.closest('button, input, form, [role="menu"]')
  )
}
