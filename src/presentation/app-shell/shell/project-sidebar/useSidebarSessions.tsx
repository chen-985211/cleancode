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

  const currentProjectId = current?.project.id
  const items = useMemo(() => {
    const entries = new Map<string, AgentNavigationEntry[]>()
    for (const agent of result?.entries ?? []) {
      const key = JSON.stringify([agent.projectId, agent.workspaceId])
      const group = entries.get(key) ?? []
      group.push(agent)
      entries.set(key, group)
    }
    const providers = new Map(
      catalog.status === 'ready' ? catalog.providers.map((p) => [p.id, p]) : []
    )
    return projects.flatMap(({ project, graph, agents }) =>
      project.workspaces.flatMap(({ workspaceId }) => {
        const projectId = project.id
        const live = graph.workspaceId === workspaceId
        const rows = live ? agents : entries.get(JSON.stringify([projectId, workspaceId]))
        return (rows ?? []).map(({ agentId, name, providerId }, order) => {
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
            current: currentProjectId === projectId && live && selectedAgentId === agentId,
            open: () => navigate?.({ target })
          }
        })
      })
    )
  }, [catalog, currentProjectId, navigate, projects, result, selectedAgentId])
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
