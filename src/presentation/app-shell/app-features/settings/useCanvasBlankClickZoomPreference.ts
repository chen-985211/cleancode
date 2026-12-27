import { saveLocalPreference } from '../../../shared/localPreferenceWrites'
import { useCallback, useState } from 'react'

import {
  readCanvasBlankClickZoomPreference,
  writeCanvasBlankClickZoomPreference
} from './canvasBlankClickZoomPreference'

export function useCanvasBlankClickZoomPreference() {
  const [zoomOnBlankClick, setZoomOnBlankClick] = useState(readCanvasBlankClickZoomPreference)
  const changeZoomOnBlankClick = useCallback((enabled: boolean) => {
    saveLocalPreference('blankZoom', () => writeCanvasBlankClickZoomPreference(enabled))
    setZoomOnBlankClick(enabled)
  }, [])
  return { zoomOnBlankClick, changeZoomOnBlankClick }
}
