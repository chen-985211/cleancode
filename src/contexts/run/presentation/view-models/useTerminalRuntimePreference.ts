import { saveLocalPreference } from '../../../../presentation/shared/localPreferenceWrites'
import { useCallback, useEffect, useState } from 'react'

import type { TerminalScrollbackRows } from '../../application/dto/TerminalRuntimeSettings'
import {
  readTerminalRuntimePreference,
  writeTerminalRuntimePreference
} from './terminalRuntimePreference'
import type { TerminalSurfaceRegistry } from '../terminal-surface/terminalSurfaceRegistry'

export function useTerminalRuntimePreference(surfaceRegistry: TerminalSurfaceRegistry) {
  const [preference, setPreference] = useState(readTerminalRuntimePreference)

  useEffect(() => {
    surfaceRegistry.setScrollbackRows(preference.scrollbackRows)
    const updateTerminalScrollback = window.cleancode?.updateTerminalScrollback
    if (typeof updateTerminalScrollback !== 'function') return
    void updateTerminalScrollback({ scrollbackRows: preference.scrollbackRows }).catch(
      () => undefined
    )
  }, [preference.scrollbackRows, surfaceRegistry])

  const changeTerminalScrollback = useCallback((scrollbackRows: TerminalScrollbackRows): void => {
    const next = { scrollbackRows }
    saveLocalPreference('scrollback', () => writeTerminalRuntimePreference(next))
    setPreference(next)
  }, [])

  return { changeTerminalScrollback, terminalScrollbackRows: preference.scrollbackRows }
}
