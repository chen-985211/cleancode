import { saveLocalPreference } from '../../../shared/localPreferenceWrites'
import { useCallback, useState } from 'react'
import {
  readCanvasNodeFocusPreference,
  writeCanvasNodeFocusPreference,
  type CanvasNodeFocusMode
} from './canvasNodeFocusPreference'

export function useCanvasNodeFocusPreference() {
  const [nodeFocusMode, setNodeFocusMode] = useState(readCanvasNodeFocusPreference)
  const changeNodeFocusMode = useCallback((mode: CanvasNodeFocusMode) => {
    saveLocalPreference('nodeFocus', () => writeCanvasNodeFocusPreference(mode))
    setNodeFocusMode(mode)
  }, [])
  return { nodeFocusMode, changeNodeFocusMode }
}
