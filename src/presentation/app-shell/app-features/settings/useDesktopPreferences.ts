import { useEffect, useRef, useState } from 'react'
import {
  desktopDefaults,
  type DesktopPreferencePatch,
  type DesktopPreferences,
  type LoginItemState
} from '../../../../platform/ipc/desktopPreferences'

export function useDesktopPreferences({ refreshOnFocus = false } = {}) {
  const [data, setData] = useState<DesktopPreferences & { loginItem?: LoginItemState }>(
    desktopDefaults
  )
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(true)
  const api = window.cleancode?.preferences
  const revision = useRef(0)
  const writing = useRef(false)
  useEffect(() => {
    if (!api) return
    async function refresh() {
      if (!api || writing.current) return
      const request = ++revision.current
      try {
        const snapshot = await api.read()
        if (request !== revision.current) return
        setData(snapshot)
        setFailed(false)
      } catch {
        if (request === revision.current) setFailed(true)
      } finally {
        if (request === revision.current) setPending(false)
      }
    }
    void refresh()
    if (refreshOnFocus) window.addEventListener('focus', refresh)
    return () => {
      revision.current++
      window.removeEventListener('focus', refresh)
    }
  }, [api, refreshOnFocus])
  async function update(change: DesktopPreferencePatch) {
    if (!api || pending || writing.current) return
    writing.current = true
    revision.current++
    setPending(true)
    try {
      const snapshot = await api.update(change)
      setData(snapshot)
      const refused =
        'openAtLogin' in change &&
        snapshot.loginItem === (change.openAtLogin ? 'disabled' : 'enabled')
      setFailed(refused)
      if (!refused) window.dispatchEvent(new Event('desktop-preferences'))
    } catch {
      setFailed(true)
    } finally {
      writing.current = false
      setPending(false)
    }
  }
  return { data, failed, pending, update, available: Boolean(api) }
}
