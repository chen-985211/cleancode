import { useLayoutEffect, useRef } from 'react'
import { useSurfaceMotionPresence } from '../../../../presentation/shared/hooks/useSurfaceMotionPresence'
import { createSpringFrameLoop } from '../../../../presentation/shared/motion/springFrameLoop'
import {
  advanceSpringAxis,
  isSpringAxisSettled,
  retargetSpringAxis,
  type SpringAxis
} from '../../../../presentation/shared/motion/motionSpring'

const dynamics = { dampingRatio: 1, response: 0.23 }
const thresholds = { value: 0.2, speed: 5 }

export function useCommitFilesMotion(expanded: boolean) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const height = useRef<SpringAxis>({ value: 0, velocity: 0 })
  const { isPresent, surfaceProps, motionId, completeMotion, reducedMotion } =
    useSurfaceMotionPresence(expanded)

  useLayoutEffect(() => {
    const panel = viewportRef.current
    const list = contentRef.current
    if (!isPresent || !panel || !list) return

    // Keep a pixel position when the loading row is replaced. A fraction of
    // the new list height would jump as soon as the Git result arrived.
    let target = expanded ? list.offsetHeight : 0
    const frames = createSpringFrameLoop((elapsed) => {
      const next = advanceSpringAxis(height.current, target, dynamics, elapsed)
      const settled = isSpringAxisSettled(next, target, thresholds)
      height.current = settled ? { value: target, velocity: 0 } : next
      panel.style.height = height.current.value + 'px'
      if (settled) completeMotion(motionId)
      return !settled
    })
    const move = () => {
      if (reducedMotion) {
        height.current = { value: target, velocity: 0 }
        panel.style.height = target + 'px'
        completeMotion(motionId)
        return
      }
      height.current = retargetSpringAxis(height.current, target, 'toward-target-only')
      frames.startSegment()
    }
    move()
    const observer = expanded
      ? new ResizeObserver(() => {
          const next = list.offsetHeight
          if (target === next) return
          target = next
          move()
        })
      : null
    observer?.observe(list)
    return () => {
      observer?.disconnect()
      frames.cancel()
    }
  }, [completeMotion, expanded, isPresent, motionId, reducedMotion])

  return { viewportRef, contentRef, isPresent, surfaceProps }
}
