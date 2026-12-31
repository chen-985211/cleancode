import { useCallback, useEffect, useMemo, useState } from 'react'
import { saveLocalPreference } from '../../../../presentation/shared/localPreferenceWrites'
import type { ProjectWorkbenchViewModel } from './ProjectWorkbenchViewModel'
import type { SidebarSessions } from './SidebarSessions'

export type ProjectStyle = 'tabs' | 'dropdown' | 'tree'

interface SidebarPreferences {
  readonly style: ProjectStyle
  readonly pinned: readonly string[]
  readonly recent: readonly string[]
  readonly visits: readonly string[]
}

const storageKey = 'cleancode.project-sidebar'
const historyLimit = 100

function readPreferences(): SidebarPreferences {
  const defaults: SidebarPreferences = {
    style: 'tabs',
    pinned: [],
    recent: [],
    visits: []
  }
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null')
    if (stored?.version !== 1) return defaults
    const ids = (value: unknown): string[] =>
      Array.isArray(value)
        ? [...new Set(value.filter((item) => typeof item === 'string' && item.length > 0))]
        : []
    return {
      style: stored.style === 'tree' || stored.style === 'dropdown' ? stored.style : 'tabs',
      pinned: ids(stored.pinned),
      recent: ids(stored.recent).slice(0, 3),
      visits: ids(stored.visits).slice(0, historyLimit)
    }
  } catch {
    return defaults
  }
}

function sameIds(a: readonly string[], b: readonly string[]) {
  return a === b || (a.length === b.length && a.every((id, index) => id === b[index]))
}

function reconcile(
  previous: SidebarPreferences,
  ids: readonly string[],
  current: string | undefined,
  completedKeys: readonly string[] | undefined
): SidebarPreferences {
  const registered = new Set(ids)
  const pinned = previous.pinned.filter((id) => registered.has(id))
  const recent = [...new Set([...(current ? [current] : []), ...previous.recent])]
    .filter((id) => registered.has(id))
    .slice(0, 3)
  // Keep the saved order as a baseline. Selection and focus never promote a row.
  const visits = !ids.length
    ? []
    : completedKeys?.length
      ? [...new Set([...completedKeys, ...previous.visits])].slice(0, historyLimit)
      : previous.visits
  if (
    sameIds(visits, previous.visits) &&
    sameIds(pinned, previous.pinned) &&
    sameIds(recent, previous.recent)
  )
    return previous
  return { ...previous, pinned, recent, visits }
}

export function useProjectSidebarPreferences<T extends ProjectWorkbenchViewModel>(
  workbenches: readonly T[],
  current: string | undefined,
  sessions?: SidebarSessions
) {
  const [stored, setStored] = useState(readPreferences)
  const [hasLoaded, setHasLoaded] = useState(false)
  const byId = useMemo(
    () => new Map(workbenches.map((item) => [item.project.id, item])),
    [workbenches]
  )
  const completedKeys = sessions?.completedKeys
  // An initially empty list precedes registry hydration. Only a later empty list means removal.
  if (current && !hasLoaded) setHasLoaded(true)
  const preferences = useMemo(
    () => (hasLoaded ? reconcile(stored, [...byId.keys()], current, completedKeys) : stored),
    [completedKeys, byId, current, hasLoaded, stored]
  )
  if (preferences !== stored) setStored(preferences)
  useEffect(() => {
    saveLocalPreference('projectSidebar', () =>
      window.localStorage.setItem(storageKey, JSON.stringify({ ...preferences, version: 1 }))
    )
  }, [preferences])

  const { style, recent, pinned, visits } = preferences
  const ordered = useMemo(
    () => [...new Set([...pinned, ...byId.keys()])].flatMap((id) => byId.get(id) ?? []),
    [byId, pinned]
  )
  const togglePin = useCallback((id: string) => {
    setStored((prev) => ({
      ...prev,
      pinned: prev.pinned.includes(id)
        ? prev.pinned.filter((item) => item !== id)
        : [id, ...prev.pinned]
    }))
  }, [])
  const history = useMemo(() => {
    const items = sessions?.items ?? []
    if (!visits.length) return items
    const rank = new Map(visits.map((key, index) => [key, index]))
    return [...items].sort(
      (a, b) => (rank.get(a.key) ?? historyLimit) - (rank.get(b.key) ?? historyLimit)
    )
  }, [sessions?.items, visits])

  return {
    style,
    pinned,
    recent,
    ordered,
    history,
    changeStyle: (style: ProjectStyle) => setStored((prev) => ({ ...prev, style })),
    togglePin,
    movePin: (id: string, before: string | undefined) =>
      setStored((prev) => {
        const pins = prev.pinned.filter((item) => item !== id)
        const target = before ? pins.indexOf(before) : -1
        pins.splice(target < 0 ? pins.length : target, 0, id)
        return { ...prev, pinned: pins }
      })
  }
}
