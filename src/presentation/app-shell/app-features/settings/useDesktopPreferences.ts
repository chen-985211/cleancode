import { useEffect } from 'react'
import { SettingsQuery, useSettingsQuery } from './SettingsQuery'
import type {
  DesktopPreferencePatch,
  DesktopPreferencesApi,
  DesktopPreferenceSnapshot
} from '../../../../platform/ipc/desktopPreferences'

type Toggle = 'openAtLogin' | 'minimizeToTray' | 'background' | 'awake'
type Menu = Awaited<ReturnType<DesktopPreferencesApi['listShells' | 'listBrowsers']>>
type Failure = 'invalid' | 'save'
interface WriteResult<T> {
  patch?: Partial<T>
  failure?: Failure
  reload?: boolean
}

class DesktopQuery<T, K extends string> extends SettingsQuery<T> {
  readonly pending = new Set<K>()
  readonly failures = new Map<K, Failure>()
  private refreshAfterWrite = false

  override async load(force = false) {
    if (this.pending.size) {
      this.refreshAfterWrite ||= force
      return
    }
    return super.load(force)
  }

  async save(key: K, write: () => Promise<WriteResult<T>>) {
    if (this.pending.has(key)) return
    this.cancel()
    this.pending.add(key)
    this.failures.delete(key)
    this.publish({})
    try {
      const { patch, failure, reload } = await write()
      if (patch) this.patch(patch)
      if (failure) this.failures.set(key, failure)
      if (reload) {
        this.refreshAfterWrite = false
        await super.load(true)
      }
    } catch {
      this.failures.set(key, 'save')
    } finally {
      this.pending.delete(key)
      this.publish({})
      if (this.refreshAfterWrite && !this.pending.size) {
        this.refreshAfterWrite = false
        await this.load(true)
      }
    }
  }
}

function createSettings(api: DesktopPreferencesApi) {
  const preferences = new DesktopQuery<DesktopPreferenceSnapshot, Toggle>(() => api.read())
  function executable(kind: 'shell' | 'browser') {
    const query = new DesktopQuery<Menu, 'selection'>(() =>
      kind === 'browser' ? api.listBrowsers() : api.listShells()
    )
    return {
      query,
      select: (path: string | null) =>
        query.save('selection', async () => {
          const result = await (kind === 'browser'
            ? api.selectBrowser(path)
            : api.selectShell(path))
          return {
            failure: result === 'invalid' ? 'invalid' : undefined,
            reload: result === 'saved'
          }
        })
    }
  }
  return {
    preferences,
    browser: executable('browser'),
    shell: executable('shell'),
    update: (key: Toggle, value: boolean) =>
      preferences.save(key, async () => {
        const patch: DesktopPreferencePatch =
          key === 'openAtLogin' ? { openAtLogin: value } : { [key]: value }
        const snapshot = await api.update(patch)
        // Each reply contains every setting. Only this field belongs to this write.
        const field = key === 'openAtLogin' ? 'loginItem' : key
        const refused =
          key === 'openAtLogin' && snapshot.loginItem === (value ? 'disabled' : 'enabled')
        if (!refused) window.dispatchEvent(new Event('desktop-preferences'))
        return { patch: { [field]: snapshot[field] }, failure: refused ? 'save' : undefined }
      })
  }
}

// The preload bridge belongs to one renderer. Changing bridges cannot reuse its reads.
const sessions = new WeakMap<DesktopPreferencesApi, ReturnType<typeof createSettings>>()
function settingsFor(api: DesktopPreferencesApi) {
  let session = sessions.get(api)
  if (!session) {
    session = createSettings(api)
    sessions.set(api, session)
  }
  return session
}

export function useDesktopSettingsPreload(open: boolean) {
  const api = window.cleancode?.preferences
  useEffect(() => {
    if (!api) return
    const { preferences, browser, shell } = settingsFor(api)
    const sources = [preferences, browser.query, shell.query]
    if (open) for (const source of sources) void source.load()
    const refresh = (source: (typeof sources)[number]) => {
      if (open) void source.load(true)
      else source.invalidate()
    }
    const focus = () => sources.forEach(refresh)
    const offBrowser = api.onBrowserFallback?.(() => refresh(browser.query))
    const offShell = api.onShellFallback?.(() => refresh(shell.query))
    window.addEventListener('focus', focus)
    return () => {
      offBrowser?.()
      offShell?.()
      window.removeEventListener('focus', focus)
    }
  }, [api, open])
}

export function useDesktopPreferences(api: DesktopPreferencesApi) {
  const { preferences, update } = settingsFor(api)
  const { data, status } = useSettingsQuery(preferences)
  return {
    data,
    readFailed: status === 'error',
    pending: preferences.pending,
    failures: preferences.failures,
    update,
    retry: () => void preferences.load(true)
  }
}

export function useExecutablePreference(api: DesktopPreferencesApi, kind: 'shell' | 'browser') {
  const { query, select } = settingsFor(api)[kind]
  const { data, status } = useSettingsQuery(query)
  return {
    data,
    readFailed: status === 'error',
    pending: query.pending,
    failures: query.failures,
    select,
    refresh: () => void query.load()
  }
}
