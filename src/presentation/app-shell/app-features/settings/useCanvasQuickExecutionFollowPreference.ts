import { saveLocalPreference } from '../../../shared/localPreferenceWrites'
import { useCallback, useState } from 'react'

import {
  readCanvasQuickExecutionFollowPreference,
  writeCanvasQuickExecutionFollowPreference
} from './canvasQuickExecutionFollowPreference'

export function useCanvasQuickExecutionFollowPreference() {
  const [preference, setPreference] = useState(readCanvasQuickExecutionFollowPreference)

  const changeFollowQuickExecutionTarget = useCallback(
    (followQuickExecutionTarget: boolean): void => {
      const next = { followQuickExecutionTarget }
      saveLocalPreference('follow', () => writeCanvasQuickExecutionFollowPreference(next))
      setPreference(next)
    },
    []
  )

  return {
    changeFollowQuickExecutionTarget,
    followQuickExecutionTarget: preference.followQuickExecutionTarget
  }
}
