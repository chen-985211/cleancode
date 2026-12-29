import { useMemo, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'

import type { WorkbenchFlowNode } from '../../types/workbenchFlowNode'
import { createWorkbenchSelectionState, projectWorkbenchSelection } from './workbenchSelectionState'
import {
  createWorkbenchNodeCreationCoordinator,
  type WorkbenchNodeCreationCoordinator
} from '../creation/workbenchNodeCreationCoordinator'

export interface WorkbenchNodeStore {
  readonly selection: ReturnType<typeof createWorkbenchSelectionState>
  readonly creation: WorkbenchNodeCreationCoordinator
  readonly getNodeTemplate: (id: string) => WorkbenchFlowNode | undefined
  readonly setNodeTemplates: (nodes: readonly WorkbenchFlowNode[]) => void
  readonly getNodes: () => WorkbenchFlowNode[]
  readonly setNodes: Dispatch<SetStateAction<WorkbenchFlowNode[]>>
  readonly subscribe: (listener: () => void) => () => void
}

// Distinguish a new visit from an intentionally empty projection (e.g. after deletion).
const awaitingProjection: WorkbenchFlowNode[] = []

export function createWorkbenchNodeStore(
  initialNodes: WorkbenchFlowNode[] = awaitingProjection
): WorkbenchNodeStore {
  let nodes = initialNodes
  let templates = new Map(initialNodes.map((node) => [node.id, node]))
  const listeners = new Set<() => void>()
  function publish(next: WorkbenchFlowNode[]) {
    if (next === nodes) return
    nodes = next
    listeners.forEach((listener) => listener())
  }
  const selection = createWorkbenchSelectionState(initialNodes, () =>
    publish(projectWorkbenchSelection(nodes, selection.get()))
  )

  return {
    selection,
    creation: createWorkbenchNodeCreationCoordinator(),
    getNodeTemplate: (id) => templates.get(id),
    setNodeTemplates: (next) => {
      templates = new Map(next.map((node) => [node.id, node]))
    },
    getNodes: () => nodes,
    setNodes: (value) => {
      const nextNodes = typeof value === 'function' ? value(nodes) : value

      if (nextNodes === nodes) return

      selection.updateNodes(nodes, nextNodes, () =>
        publish(projectWorkbenchSelection(nextNodes, selection.get()))
      )
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

export function useWorkbenchNodes(
  store: WorkbenchNodeStore,
  initialNodes?: WorkbenchFlowNode[]
): WorkbenchFlowNode[] {
  const read = () => {
    const nodes = store.getNodes()
    return nodes === awaitingProjection && initialNodes ? initialNodes : nodes
  }
  return useSyncExternalStore(store.subscribe, read, read)
}

export function useWorkspaceNodeStore(
  scope: Pick<WorkbenchFlowNode['data']['identity'], 'projectId' | 'workspaceId'> | undefined
): WorkbenchNodeStore {
  // A new visit owns new writers, even on A → B → A. Derive it without restarting AppShell.
  return useMemo(() => createWorkbenchNodeStore(), [scope?.projectId, scope?.workspaceId])
}
