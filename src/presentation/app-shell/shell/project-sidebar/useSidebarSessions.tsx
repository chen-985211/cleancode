import { useEffect, useMemo, useState } from 'react'
import type {
  AgentNavigationEntry,
  AgentNavigationScope
} from '../../../../contexts/agent/application/dto/WorkspaceAgentSnapshot'
import { AgentProviderIcon } from '../../../../contexts/agent/presentation/components/AgentProviderIcon'
import {
  useAgentProviderCatalog,
  formatProviderDisplayName
} from '../../../../contexts/agent/presentation/view-models/useAgentProviderCatalog'
import type { SidebarSessions } from '../../../../contexts/project/presentation/view-models/SidebarSessions'
import { createCanvasObjectIdentityKey } from '../../../../shared-kernel/domain/value-objects/CanvasObjectIdentity'
import type { WorkbenchSnapshot } from '../../types/workbenchSnapshot'
import type { AgentActivityNavigationTarget } from '../../types/agentActivityNavigation'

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
    const rows = agents.map(({ agentId, name, providerId }, order) => ({
      agentId,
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
  const items = useMemo(() => {
    const providers = new Map(
      catalog.status === 'ready' ? catalog.providers.map((p) => [p.id, p]) : []
    )
    return rows.map(({ projectId, workspaceId, agentId, name, providerId, order }) => {
      const provider = providers.get(providerId)
      const target = { projectId, workspaceId, objectId: agentId, objectKind: 'agent' as const }
      return {
        key: createCanvasObjectIdentityKey(target),
        projectId,
        workspaceId,
        name,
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
  }, [catalog, currentProjectId, currentWorkspaceId, navigate, rows, selectedAgentId])
  return {
    items,
    loading: !!query && result?.query !== query,
    failed: !!query && result?.query === query && result.failed,
    retry: () => {
      setResult(null)
      setAttempt((value) => value + 1)
    }
  }
}
