import { useEffect, useLayoutEffect, useMemo, type RefObject } from 'react'

import {
  createSurfaceSpringMotionController,
  type SurfaceSpringPreset
} from '../motion/surfaceSpringMotion'
import type { SurfaceMotionPresence } from './useSurfaceMotionPresence'

export function useSurfaceSpringMotion(
  open: boolean,
  rootRef: RefObject<HTMLDivElement | null>,
  presence: SurfaceMotionPresence,
  preset: SurfaceSpringPreset | undefined,
  onProgress?: (progress: number) => void
): void {
  const controller = useMemo(
    () => (preset ? createSurfaceSpringMotionController({ preset }) : null),
    [preset]
  )
  const completeMotion = presence.completeMotion
  const motionId = presence.motionId
  const reducedMotion = presence.reducedMotion

  useLayoutEffect(() => {
    if (!controller) return
    controller.intentChanged(rootRef.current, {
      onProgress,
      onSettled: () => completeMotion(motionId),
      reducedMotion,
      visible: open
    })
  }, [completeMotion, controller, motionId, onProgress, open, reducedMotion, rootRef])

  useEffect(() => () => controller?.dispose(), [controller])
}
