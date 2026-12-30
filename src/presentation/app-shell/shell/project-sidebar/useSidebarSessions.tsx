import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore
} from 'react'
import type {
  AgentNavigationEntry,
  AgentNavigationScope
} from '../../../../contexts/agent/application/dto/WorkspaceAgentSnapshot'
import { AgentProviderIcon } from '../../../../contexts/agent/presentation/components/AgentProviderIcon'
import { AgentActivityStoreContext } from '../../../../contexts/agent/presentation/view-models/useAgentActivitySnapshots'
import {
  useAgentProviderCatalog,
  formatProviderDisplayName
} from '../../../../contexts/agent/presentation/view-models/useAgentProviderCatalog'
import type { SidebarSessions } from '../../../../contexts/project/presentation/view-models/SidebarSessions'
import { createCanvasObjectIdentityKey } from '../../../../shared-kernel/domain/value-objects/CanvasObjectIdentity'
import type { WorkbenchSnapshot } from '../../types/workbenchSnapshot'
import type { AgentActivityNavigationTarget } from '../../types/agentActivityNavigation'

import { AgentSessionBindingContext } from '../../coordinators/agentSessionBindingContext'

const emptySnapshot = () => undefined
const noSubscription = () => emptySnapshot

interface NavigationResult {
  readonly query: string
  readonly entries: readonly AgentNavigationEntry[]
  readonly failed: boolean
}

interface NavigationRow extends AgentNavigationEntry {
  readonly order: number
}

// Workbench and graph snapshots change on every canvas edit. A live Agent list is
// immutable and can outlive both. Weak keys keep its display rows only while it lives.
function createLiveRows() {
  const cache = new WeakMap<readonly AgentNavigationEntry[], readonly NavigationRow[]>()
  return (
    agents: readonly AgentNavigationEntry[] | undefined,
    projectId: string,
    workspaceId: string
  ) => {
    if (!agents?.length) return []
    const cached = cache.get(agents)
    if (cached && cached[0]?.projectId === projectId && cached[0].workspaceId === workspaceId)
      return cached
    const rows = agents.map(({ agentId, name, providerId, conversationTitle }, order) => ({
      agentId,
      conversationTitle,
      name,
      order,
      projectId,
      providerId,
      workspaceId
    }))
    cache.set(agents, rows)
    return rows
  }
}

function sameRows(previous: readonly NavigationRow[], next: readonly NavigationRow[]) {
  return (
    previous.length === next.length &&
    previous.every((row, index) => {
      const other = next[index]!
      if (row === other) return true
      return (
        row.projectId === other.projectId &&
        row.workspaceId === other.workspaceId &&
        row.agentId === other.agentId &&
        row.providerId === other.providerId &&
        row.name === other.name &&
        row.conversationTitle === other.conversationTitle &&
        row.order === other.order
      )
    })
  )
}

export function useSidebarSessions(
  workbenches: readonly WorkbenchSnapshot[],
  current: WorkbenchSnapshot | null,
  selectedAgentId: string | null,
  navigate?: (target: AgentActivityNavigationTarget) => void
): SidebarSessions {
  const catalog = useAgentProviderCatalog()
  const activity = useContext(AgentActivityStoreContext)
  const completions = useSyncExternalStore(
    activity?.subscribe ?? noSubscription,
    activity?.getAgentCompletions ?? emptySnapshot
  )
  const bindings = useContext(AgentSessionBindingContext)
  const titles = useSyncExternalStore(
    bindings?.subscribeTitles ?? noSubscription,
    bindings?.getTitles ?? emptySnapshot
  )
  const [result, setResult] = useState<NavigationResult | null>(null)
  const [attempt, setAttempt] = useState(0)
  const projects = useMemo(
    () => workbenches.map((item) => (item.project.id === current?.project.id ? current : item)),
    [workbenches, current]
  )
  const read = window.cleancode?.listAgentNavigation
  // A graph update (including dragging a node) must not cause a filesystem read.
  const query = useMemo(() => {
    if (!read) return ''
    const inactive = projects.flatMap(({ project, graph }) =>
      project.workspaces
        .filter((workspace) => workspace.workspaceId !== graph.workspaceId)
        .map(({ workspaceId }) => ({ projectId: project.id, workspaceId }))
    )
    return inactive.length ? JSON.stringify(inactive) : ''
  }, [projects, read])
  if (result && result.query !== query) setResult(null)
  useEffect(() => {
    if (!query || !read) return
    let canceled = false
    void read(JSON.parse(query) as AgentNavigationScope[]).then(
      (entries) => {
        if (!canceled) setResult({ query, entries, failed: false })
      },
      () => {
        if (!canceled) setResult({ query, entries: [], failed: true })
      }
    )
    return () => {
      canceled = true
    }
  }, [attempt, query, read])

  // Keep only display fields for still registered scopes while a new read is
  // pending. Live workbenches and completed reads (including empty lists) win.
  const [rows, setRows] = useState<readonly NavigationRow[]>([])
  const inactive = !query
    ? undefined
    : result?.query === query && !result.failed
      ? result.entries
      : rows
  const liveRows = useMemo(() => createLiveRows(), [])
  const byScope = useMemo(() => {
    const entries = new Map<string, NavigationRow[]>()
    for (const agent of inactive ?? []) {
      const key = JSON.stringify([agent.projectId, agent.workspaceId])
      const group = entries.get(key) ?? []
      group.push({ ...agent, order: group.length })
      entries.set(key, group)
    }
    return entries
  }, [inactive])
  const visible = useMemo(
    () =>
      projects.flatMap(({ project, graph, agents }) =>
        project.workspaces.flatMap(({ workspaceId }) =>
          graph.workspaceId === workspaceId
            ? liveRows(agents, project.id, workspaceId)
            : (byScope.get(JSON.stringify([project.id, workspaceId])) ?? [])
        )
      ),
    [projects, liveRows, byScope]
  )
  if (!sameRows(rows, visible)) setRows(visible)

  // When no Agent is selected the active canvas does not affect this list.
  const currentProjectId = selectedAgentId ? current?.project.id : undefined
  const currentWorkspaceId = selectedAgentId ? current?.graph.workspaceId : undefined
  const targets = useMemo(
    () =>
      rows.map((row) => {
        const { projectId, workspaceId, agentId: objectId } = row
        const target = { projectId, workspaceId, objectId, objectKind: 'agent' as const }
        return { row, target, key: createCanvasObjectIdentityKey(target) }
      }),
    [rows]
  )
  useLayoutEffect(() => {
    bindings?.retainListedTitles(
      new Map(targets.map(({ key, row }) => [key, row.conversationTitle]))
    )
  }, [bindings, targets])
  const completedKeys = useMemo(() => {
    if (!completions?.length) return []
    const listed = new Set(targets.map(({ key }) => key))
    return completions.map(({ key }) => key).filter((key) => listed.has(key))
  }, [completions, targets])
  const items = useMemo(() => {
    const providers = new Map(
      catalog.status === 'ready' ? catalog.providers.map((p) => [p.id, p]) : []
    )
    return targets.map(({ row, target, key }) => {
      const { projectId, workspaceId, agentId, name, conversationTitle, providerId, order } = row
      const provider = providers.get(providerId)
      const live = titles?.get(key)
      const title = live?.providerId === providerId ? live.title : conversationTitle
      return {
        key,
        projectId,
        workspaceId,
        name: title || name,
        order,
        providerName: provider?.displayName ?? formatProviderDisplayName(providerId),
        icon: <AgentProviderIcon icon={provider?.icon ?? null} />,
        current:
          currentProjectId === projectId &&
          currentWorkspaceId === workspaceId &&
          selectedAgentId === agentId,
        open: () => navigate?.({ target })
      }
    })
  }, [catalog, currentProjectId, currentWorkspaceId, navigate, targets, selectedAgentId, titles])
  return {
    items,
    completedKeys,
    loading: !!query && result?.query !== query,
    failed: !!query && result?.query === query && result.failed,
    retry: () => {
      setResult(null)
      setAttempt((value) => value + 1)
    }
  }
}
