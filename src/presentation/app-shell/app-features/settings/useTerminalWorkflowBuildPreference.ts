import { saveLocalPreference } from '../../../shared/localPreferenceWrites'
import { useCallback, useState } from 'react'

import {
  readTerminalWorkflowBuildPreference,
  writeTerminalWorkflowBuildPreference,
  type TerminalWorkflowBuildMode
} from './terminalWorkflowBuildPreference'

export function useTerminalWorkflowBuildPreference() {
  const [preference, setPreference] = useState(readTerminalWorkflowBuildPreference)

  const changeTerminalWorkflowBuildMode = useCallback((mode: TerminalWorkflowBuildMode): void => {
    const next = { mode }
    saveLocalPreference('workflow', () => writeTerminalWorkflowBuildPreference(next))
    setPreference(next)
  }, [])

  return {
    changeTerminalWorkflowBuildMode,
    terminalWorkflowBuildMode: preference.mode
  }
}
