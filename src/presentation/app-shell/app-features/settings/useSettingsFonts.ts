import { useRef, useState } from 'react'
import { fontProbe, localFontFamilies } from '../../../shared/fonts/localFonts'

// Only reuse the measurements when the system returns the same family names.
interface FontCatalog {
  families: string[]
  monospace?: string[]
  matching?: Promise<string[]>
}
let recent: FontCatalog | undefined

function catalogFor(families: string[]) {
  if (
    !recent ||
    families.length !== recent.families.length ||
    families.some((name, index) => name !== recent?.families[index])
  )
    recent = { families }
  return recent
}

async function findMonospace(families: string[]) {
  if (!families.length) return []
  const probe = fontProbe()
  const choices: string[] = []
  // Cold font matching is expensive. Let input and paint run between batches.
  const batchSize = 12
  for (let start = 0; start < families.length; start += batchSize) {
    if (start > 0) await globalThis.scheduler?.yield()
    choices.push(...families.slice(start, start + batchSize).filter(probe.monospace))
  }
  return choices
}

function monospaceFonts(catalog: FontCatalog) {
  return (catalog.matching ??= findMonospace(catalog.families).then((names) => {
    catalog.monospace = names
    return names
  }))
}

// Both pickers share the first read for this settings visit. Only a deliberate
// click on a font menu may prompt for access.
interface FontPreload {
  pending?: Promise<void>
  catalog?: FontCatalog
}
let preload: FontPreload | undefined

async function prepare(visit: FontPreload) {
  let permission: PermissionStatus
  try {
    permission = await navigator.permissions.query({ name: 'local-fonts' as PermissionName })
  } catch {
    // Some hosts expose local fonts without supporting the permission query.
    return
  }
  if (permission.state !== 'granted' || preload !== visit) return
  const names = await localFontFamilies()
  if (preload !== visit || !names.length) return
  visit.catalog = catalogFor(names)
  void monospaceFonts(visit.catalog)
}

export function preloadSettingsFonts() {
  if (!('queryLocalFonts' in window) || !navigator.permissions) return
  const visit: FontPreload = {}
  preload = visit
  visit.pending = prepare(visit)
  return () => {
    if (preload === visit) preload = undefined
  }
}

export function useSettingsFonts(terminal: boolean) {
  const [families, setFamilies] = useState<string[]>()
  const latest = useRef(0)
  async function refresh() {
    if (!('queryLocalFonts' in window)) return
    const request = ++latest.current
    const visit = preload
    if (visit && !visit.catalog) await visit.pending
    if (request !== latest.current || visit !== preload) return
    let catalog = visit?.catalog
    // On subsequent opens keep the displayed list while checking for font changes.
    if (!catalog || families) {
      const names = await localFontFamilies()
      if (request !== latest.current || visit !== preload) return
      catalog = catalogFor(names)
      if (visit) visit.catalog = catalog
    }
    const choices = terminal
      ? (catalog.monospace ?? (await monospaceFonts(catalog)))
      : catalog.families
    if (request === latest.current && visit === preload) setFamilies(choices)
  }
  return { families, refresh }
}
