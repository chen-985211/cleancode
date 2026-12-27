import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { useAgentCreationProviders } from '../../../contexts/agent/presentation/view-models/useAgentCreationProviders'
import { SettingsQuery } from '../app-features/settings/SettingsQuery'
import type { WorkspaceDefaultsAutosave } from './WorkspaceDefaultsAutosave'

async function readTemplates(scope: { type: 'project'; projectId: string } | { type: 'global' }) {
  const templates = await window.cleancode!.listBlockTemplates({ scope })
  return templates.map(({ id, name, type }) => ({ id, name, type, source: scope.type }))
}

function projectQueries(projectId: string, directory: string, store: WorkspaceDefaultsAutosave) {
  const request = { projectDirectory: directory }
  return {
    defaults: new SettingsQuery(async () => {
      const draft = store.get(directory)
      // A read started during a write can return after the write has already succeeded.
      if (draft?.status === 'saving' || draft?.status === 'error') return
      const result = await window.cleancode!.getWorkspaceDefaults(request)
      store.refresh(directory, result, draft?.revision)
    }),
    templates: new SettingsQuery(() => readTemplates({ type: 'project', projectId })),
    operations: new SettingsQuery(async () => {
      const entries = await window.cleancode!.listWorkspaceInitializations(request)
      return entries.map((item) => item.initialization)
    })
  }
}

class WorkspaceSettingsQueries {
  private readonly visited = new Set<string>()
  private readonly projects = new Map<string, ReturnType<typeof projectQueries>>()
  readonly global = new SettingsQuery(() => readTemplates({ type: 'global' }))
  project(id: string, directory: string, store: WorkspaceDefaultsAutosave) {
    const key = JSON.stringify([id, directory])
    this.visited.add(key)
    let queries = this.projects.get(key)
    if (!queries) {
      queries = projectQueries(id, directory, store)
      this.projects.set(key, queries)
    }
    return queries
  }
  close() {
    // Templates and recovery operations can change on the workbench between visits.
    for (const [key, project] of this.projects) {
      if (!this.visited.has(key)) {
        this.projects.delete(key)
        continue
      }
      project.defaults.invalidate()
      project.templates.invalidate()
      project.operations.invalidate(true)
    }
    this.visited.clear()
    this.global.invalidate()
  }
}

type AgentCreation = ReturnType<typeof useAgentCreationProviders>
export const WorkspaceSettingsContext = createContext<{
  queries: WorkspaceSettingsQueries
  agents: AgentCreation
  open: boolean
} | null>(null)

export function useWorkspaceSettingsScope(agents: AgentCreation, open: boolean) {
  const [queries] = useState(() => new WorkspaceSettingsQueries())
  useEffect(() => {
    if (!open) queries.close()
  }, [open, queries])
  return { queries, agents, open }
}

export function useWorkspaceSettings(
  id: string,
  directory: string,
  store: WorkspaceDefaultsAutosave
) {
  const { queries, agents, open } = useContext(WorkspaceSettingsContext)!
  const project = useMemo(
    () => queries.project(id, directory, store),
    [queries, id, directory, store]
  )
  return { project, global: queries.global, agents, open }
}
