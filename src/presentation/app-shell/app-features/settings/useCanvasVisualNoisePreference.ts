import { saveLocalPreference } from '../../../shared/localPreferenceWrites'
import { useCallback, useState } from 'react'

import {
  readCanvasVisualNoisePreference,
  writeCanvasVisualNoisePreference
} from './canvasVisualNoisePreference'

export function useCanvasVisualNoisePreference() {
  const [preference, setPreference] = useState(readCanvasVisualNoisePreference)

  const changeReduceVisualNoise = useCallback((reduceVisualNoise: boolean): void => {
    const next = { reduceVisualNoise }
    saveLocalPreference('visualNoise', () => writeCanvasVisualNoisePreference(next))
    setPreference(next)
  }, [])

  return {
    changeReduceVisualNoise,
    reduceVisualNoise: preference.reduceVisualNoise
  }
}
