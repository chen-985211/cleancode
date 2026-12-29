import { useEffect, useMemo, useState } from 'react'
import { saveLocalPreference } from '../../../../presentation/shared/localPreferenceWrites'
import type { ProjectWorkbenchViewModel } from './ProjectWorkbenchViewModel'
import type { SidebarSession } from './SidebarSessions'

export type ProjectStyle = 'tabs' | 'dropdown' | 'tree'

interface SidebarPreferences {
  readonly style: ProjectStyle
  readonly pinned: readonly string[]
  readonly recent: readonly string[]
  readonly tabs: readonly string[]
  readonly visits: readonly string[]
}

const storageKey = 'cleancode.project-sidebar'
const tabLimit = 4

function readPreferences(): SidebarPreferences {
  const defaults: SidebarPreferences = {
    style: 'tabs',
    pinned: [],
    recent: [],
    tabs: [],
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
      tabs: ids(stored.tabs).slice(0, tabLimit),
      visits: ids(stored.visits).slice(0, 100)
    }
  } catch {
    return defaults
  }
}

function sameIds(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

function reconcile(
  previous: SidebarPreferences,
  ids: readonly string[],
  current: string | undefined,
  sessionKey: string | undefined
): SidebarPreferences {
  const registered = new Set(ids)
  const pinned = previous.pinned.filter((id) => registered.has(id))
  const recent = [...new Set([...(current ? [current] : []), ...previous.recent])]
    .filter((id) => registered.has(id))
    .slice(0, 3)
  const tabs = [...new Set([...previous.tabs, ...recent, ...ids])]
    .filter((id) => registered.has(id))
    .slice(0, tabLimit)
  if (current && registered.has(current) && !tabs.includes(current)) {
    const index = tabs.findLastIndex((id) => !recent.includes(id))
    tabs[index < 0 ? tabs.length - 1 : index] = current
  }
  let visits = previous.visits
  if (!ids.length && visits.length) visits = []
  else if (sessionKey && visits[0] !== sessionKey)
    visits = [sessionKey, ...visits.filter((key) => key !== sessionKey)].slice(0, 100)
  if (
    visits === previous.visits &&
    sameIds(pinned, previous.pinned) &&
    sameIds(recent, previous.recent) &&
    sameIds(tabs, previous.tabs)
  )
    return previous
  return { ...previous, pinned, recent, tabs, visits }
}

export function useProjectSidebarPreferences<T extends ProjectWorkbenchViewModel>(
  workbenches: readonly T[],
  current: string | undefined,
  sessions: readonly SidebarSession[]
) {
  const [stored, setStored] = useState(readPreferences)
  const [hasLoaded, setHasLoaded] = useState(false)
  const byId = useMemo(
    () => new Map(workbenches.map((item) => [item.project.id, item])),
    [workbenches]
  )
  const activeSession = sessions.find((item) => item.current)?.key
  // An initially empty list precedes registry hydration. Only a later empty list means removal.
  if (current && !hasLoaded) setHasLoaded(true)
  const preferences = useMemo(
    () => (hasLoaded ? reconcile(stored, [...byId.keys()], current, activeSession) : stored),
    [activeSession, byId, current, hasLoaded, stored]
  )
  if (preferences !== stored) setStored(preferences)
  useEffect(() => {
    saveLocalPreference('projectSidebar', () =>
      window.localStorage.setItem(storageKey, JSON.stringify({ ...preferences, version: 1 }))
    )
  }, [preferences])

  const { style, recent, pinned, tabs, visits } = preferences
  const projectsFor = (ids: Iterable<string>) =>
    [...new Set(ids)].flatMap((id) => byId.get(id) ?? [])
  const ordered = projectsFor([...pinned, ...byId.keys()])
  // Use the same slots for a pending choice from search, without persisting a
  // visit until the workspace actually opens.
  const tabsFor = (selected: T) => {
    const id = selected.project.id
    const slots =
      id === current || tabs.includes(id) || pinned.includes(id)
        ? tabs
        : reconcile(preferences, [...byId.keys()], id, activeSession).tabs
    const visible = projectsFor([...pinned, ...slots]).slice(0, Math.max(pinned.length, tabLimit))
    if (!visible.some((item) => item.project.id === id)) {
      if (visible.length >= tabLimit && visible.length > pinned.length) visible.pop()
      visible.push(selected)
    }
    return visible
  }
  const history = useMemo(() => {
    const rank = new Map(visits.map((key, index) => [key, index]))
    return [...sessions].sort(
      (a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity)
    )
  }, [sessions, visits])

  return {
    style,
    pinned,
    recent,
    ordered,
    tabsFor,
    history,
    changeStyle: (style: ProjectStyle) => setStored((prev) => ({ ...prev, style })),
    togglePin: (id: string) =>
      setStored((prev) => ({
        ...prev,
        pinned: prev.pinned.includes(id)
          ? prev.pinned.filter((item) => item !== id)
          : [id, ...prev.pinned]
      })),
    movePin: (id: string, before: string | undefined) =>
      setStored((prev) => {
        const pins = prev.pinned.filter((item) => item !== id)
        const target = before ? pins.indexOf(before) : -1
        pins.splice(target < 0 ? pins.length : target, 0, id)
        return { ...prev, pinned: pins }
      })
  }
}
