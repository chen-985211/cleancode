import { saveLocalPreference } from '../../../shared/localPreferenceWrites'
import { useCallback, useRef, useState } from 'react'

import {
  getDefaultApplicationShortcutBindings,
  resolveShortcutPlatform,
  type ShortcutPlatform,
  type ApplicationShortcutBinding,
  type ApplicationShortcutBindings,
  type ApplicationShortcutCommand
} from './applicationShortcuts'
import {
  readApplicationShortcutBindings,
  writeApplicationShortcutBindings
} from './applicationShortcutPreference'

export function useApplicationShortcutPreference(
  platform: ShortcutPlatform = resolveShortcutPlatform()
) {
  const [bindings, setBindings] = useState<ApplicationShortcutBindings>(() =>
    readApplicationShortcutBindings(window.localStorage, platform)
  )

  const latest = useRef(bindings)
  const save = useCallback((next: ApplicationShortcutBindings) => {
    latest.current = next
    saveLocalPreference('shortcuts', () => writeApplicationShortcutBindings(next))
    setBindings(next)
  }, [])
  const changeBinding = useCallback(
    (command: ApplicationShortcutCommand, binding: ApplicationShortcutBinding | null): void => {
      save({ ...latest.current, [command]: binding })
    },
    [save]
  )

  const resetAllBindings = useCallback((): void => {
    save(getDefaultApplicationShortcutBindings(platform))
  }, [platform, save])

  return { bindings, changeBinding, resetAllBindings }
}
