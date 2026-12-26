import { useEffect, useSyncExternalStore } from 'react'
import { terminalFontMenu } from '../../../../contexts/run/presentation/terminal-surface/terminalFonts'
import { fontProbe, localFontFamilies } from '../../../shared/fonts/localFonts'

interface FontCatalog {
  families?: string[]
  terminalMenu?: ReturnType<typeof terminalFontMenu>
  loading?: boolean
}

// The app shell stays mounted while settings and the individual menus close.
let catalog: FontCatalog = {}
let permission: PermissionStatus | undefined
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function publish(next: FontCatalog) {
  catalog = next
  for (const listener of listeners) listener()
}

async function loadFonts() {
  if (
    catalog.loading ||
    catalog.families ||
    permission?.state === 'denied' ||
    !('queryLocalFonts' in window)
  )
    return
  const request = { loading: true }
  publish(request)
  const families = await localFontFamilies()
  // A revoked permission or a disposed shell invalidates outstanding work.
  if (catalog !== request) return
  if (!families.length) return publish({})

  // Make interface fonts available before the slower monospace checks finish.
  const interfaceFonts = families.filter((name) => name !== 'Geist' && name !== 'system')
  const matching = { families: interfaceFonts, loading: true }
  publish(matching)
  const probe = fontProbe()
  const monospace: string[] = []
  const batchSize = 12
  for (let start = 0; start < families.length; start += batchSize) {
    if (start > 0) await globalThis.scheduler?.yield()
    if (catalog !== matching) return
    monospace.push(...families.slice(start, start + batchSize).filter(probe.monospace))
  }
  publish({ families: interfaceFonts, terminalMenu: terminalFontMenu(probe.installed, monospace) })
}

function handlePermissionChange() {
  if (permission?.state !== 'granted') publish({})
}

function disposeFonts() {
  permission?.removeEventListener('change', handlePermissionChange)
  permission = undefined
  catalog = {}
}

export function useSettingsFontPreload(open: boolean) {
  useEffect(() => disposeFonts, [])
  useEffect(() => {
    if (
      !open ||
      catalog.loading ||
      catalog.families ||
      !('queryLocalFonts' in window) ||
      !navigator.permissions
    )
      return
    // A permission prompt must only result from deliberately opening a picker.
    let closed = false
    async function prepare() {
      if (!permission) {
        let status: PermissionStatus
        try {
          status = await navigator.permissions.query({ name: 'local-fonts' as PermissionName })
        } catch {
          // Hosts without a local-fonts permission query still support manual reads.
          return
        }
        if (closed) return
        permission = status
        permission.addEventListener('change', handlePermissionChange)
      }
      if (permission.state === 'granted') await loadFonts()
    }
    void prepare()
    return () => {
      closed = true
    }
  }, [open])
}

export function useSettingsFonts(terminal: boolean) {
  const snapshot = useSyncExternalStore(subscribe, () => catalog)
  const ready = terminal ? snapshot.terminalMenu : snapshot.families
  return {
    families: snapshot.families,
    terminalMenu: snapshot.terminalMenu,
    loading: !ready && snapshot.loading,
    loadFonts
  }
}
