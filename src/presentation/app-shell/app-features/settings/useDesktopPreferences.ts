import { useEffect, useState } from 'react'
import {
  desktopDefaults,
  type DesktopPreferencePatch
} from '../../../../platform/ipc/desktopPreferences'
export function useDesktopPreferences() {
  const [data, setData] = useState(desktopDefaults)
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(true)
  const api = window.cleancode?.preferences
  useEffect(() => {
    let active = true
    if (api)
      void api
        .read()
        .then((value) => {
          if (active) setData(value)
        })
        .catch(() => {
          if (active) setFailed(true)
        })
        .finally(() => {
          if (active) setPending(false)
        })
    return () => {
      active = false
    }
  }, [api])
  async function update(change: DesktopPreferencePatch) {
    if (!api || pending) return
    setPending(true)
    try {
      setData(await api.update(change))
      setFailed(false)
      window.dispatchEvent(new Event('desktop-preferences'))
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }
  return { data, failed, pending, update, available: Boolean(api) }
}
