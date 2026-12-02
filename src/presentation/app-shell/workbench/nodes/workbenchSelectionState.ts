import { useMemo, useSyncExternalStore, type SetStateAction } from 'react'
import type { WorkbenchFlowNode } from '../../types/workbenchFlowNode'
import {
  readAgentIdFromFlowNodeId,
  toAgentFlowNodeId
} from '../../projections/agentConsoleFlowNode'

type NodeType = WorkbenchFlowNode['type']
type NodeTarget = Pick<WorkbenchFlowNode, 'type' | 'id'>
type Selection = Partial<Record<NodeType, string[]>>
const emptyIds: string[] = []

export function createWorkbenchSelectionState(initial: WorkbenchFlowNode[], project: () => void) {
  let selected: Selection = {}
  for (const node of initial) {
    if (node.selected) (selected[node.type] ??= []).push(node.id)
  }
  const listeners = new Set<() => void>()
  function replace(next: Selection, publish = project) {
    selected = next
    publish()
    for (const listener of listeners) listener()
  }
  function updateNodes(
    previous: WorkbenchFlowNode[],
    next: WorkbenchFlowNode[],
    publish: () => void
  ) {
    const kinds = Object.keys(selected) as NodeType[]
    if (
      !kinds.length ||
      (previous.length === next.length &&
        next.every(
          (node, index) => node.id === previous[index]!.id && node.type === previous[index]!.type
        ))
    ) {
      publish()
      return
    }
    const before = new Map(previous.map((node) => [node.id, node.type]))
    const after = new Map(next.map((node) => [node.id, node.type]))
    let remaining = selected
    for (const kind of kinds) {
      const ids = selected[kind]!
      const retained = ids.filter((id) => after.get(id) === kind || before.get(id) !== kind)
      if (retained.length === ids.length) continue
      if (remaining === selected) remaining = { ...selected }
      if (retained.length) remaining[kind] = retained
      else delete remaining[kind]
    }
    if (remaining === selected) publish()
    else replace(remaining, publish)
  }
  function select(node: NodeTarget | null) {
    const count = Object.keys(selected).length
    if (!node) {
      if (count) replace({})
      return
    }
    const ids = selected[node.type]
    if (count !== 1 || ids?.length !== 1 || ids[0] !== node.id) replace({ [node.type]: [node.id] })
  }
  function updateIds(type: NodeType, update: SetStateAction<string[]>) {
    const previous = selected[type] ?? emptyIds
    const ids = typeof update === 'function' ? update(previous) : update
    if (ids.length === previous.length && ids.every((id, i) => id === previous[i])) return
    if (!ids.length) {
      const next = { ...selected }
      delete next[type]
      replace(next)
    } else {
      // In combination editing the shell and candidate terminals can coexist.
      const group = type === 'terminal' ? selected.terminalGroup : undefined
      replace(group ? { terminalGroup: group, terminal: ids } : { [type]: ids })
    }
  }
  return {
    get: () => selected,
    select,
    updateIds,
    updateNodes,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}

export function projectWorkbenchSelection(nodes: WorkbenchFlowNode[], selected: Selection) {
  const byType = new Map<NodeType, Set<string>>()
  for (const type of Object.keys(selected) as NodeType[]) byType.set(type, new Set(selected[type]))
  let changed = false
  const next = nodes.map((node) => {
    const active = !!byType.get(node.type)?.has(node.id) && !node.data?.isParkedInCollapsedGroup
    const mirror = node.data && 'isSelected' in node.data && node.data.isSelected !== active
    if (Boolean(node.selected) === active && !mirror) return node
    changed = true
    return mirror
      ? ({
          ...node,
          selected: active,
          data: { ...node.data, isSelected: active }
        } as WorkbenchFlowNode)
      : { ...node, selected: active }
  })
  return changed ? next : nodes
}

/** The graph membership editor and Agent navigation expose domain ids to their callers. */
export function useWorkbenchSelectionFields(
  selection: ReturnType<typeof createWorkbenchSelectionState>
) {
  const selected = useSyncExternalStore(selection.subscribe, selection.get, selection.get)
  const setters = useMemo(
    () => ({
      setSelectedTerminalBlockIds: (ids: SetStateAction<string[]>) =>
        selection.updateIds('terminal', ids),
      setSelectedTerminalGroupId: (update: SetStateAction<string | null>) =>
        selection.updateIds('terminalGroup', (ids) => {
          const id = typeof update === 'function' ? update(ids[0] ?? null) : update
          return id ? [id] : emptyIds
        }),
      setSelectedAgentId: (update: SetStateAction<string | null>) =>
        selection.updateIds('agentConsole', (ids) => {
          const id =
            typeof update === 'function'
              ? update(ids[0] ? readAgentIdFromFlowNodeId(ids[0]) : null)
              : update
          return id ? [toAgentFlowNodeId(id)] : emptyIds
        })
    }),
    [selection]
  )
  return {
    ...setters,
    selectedWorkbenchNodeId: selected.terminalGroup?.[0] ?? Object.values(selected)[0]?.[0] ?? null,
    selectedTerminalBlockIds: selected.terminal ?? emptyIds,
    selectedTerminalGroupId: selected.terminalGroup?.[0] ?? null,
    selectedAgentId: selected.agentConsole?.[0]
      ? readAgentIdFromFlowNodeId(selected.agentConsole[0])
      : null
  }
}
