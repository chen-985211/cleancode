import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { createSpringFrameLoop } from '../../../../presentation/shared/motion/springFrameLoop'
import { createBlackHoleRenderer } from '../motion/quickExecutionBlackHole'

const captureSpeed = 1.75
const responseRate = 14

export function QuickExecutionBlackHole({ active }: { readonly active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const isActive = useEffectEvent(() => active)

  useEffect(() => {
    const canvas = canvasRef.current!
    let scene: ReturnType<typeof createBlackHoleRenderer> = null
    let time = 0
    let capture = 0

    // Defer context creation until after pointer capture, even on the first drag.
    const loop = createSpringFrameLoop((seconds) => {
      if (!scene) {
        scene = createBlackHoleRenderer(canvas, () => setReady(true))
        if (!scene) return false
      }

      // Integrate the exponential speed transition to keep phase continuous on reversals.
      const target = isActive() ? 1 : 0
      const change = (target - capture) * (1 - Math.exp(-responseRate * seconds))
      capture += change
      time += seconds + (captureSpeed - 1) * (target * seconds - change / responseRate)
      return scene.draw(time, capture)
    })
    const onLoss = () => {
      loop.cancel()
      setReady(false)
    }
    canvas.addEventListener('webglcontextlost', onLoss)
    loop.startSegment()
    return () => {
      loop.cancel()
      canvas.removeEventListener('webglcontextlost', onLoss)
      scene?.dispose()
    }
  }, [])

  return (
    <span
      className="quick-execution__black-hole-visual"
      data-quick-execution-black-hole={ready ? 'webgl' : 'static'}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </span>
  )
}
