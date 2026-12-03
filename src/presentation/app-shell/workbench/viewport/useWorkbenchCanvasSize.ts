import { useEffect, useState, type RefObject } from 'react'
import type { WorkbenchCanvasProps } from '../workbenchCanvasProps'

export function useWorkbenchCanvasSize(
  surfaceRef: RefObject<HTMLDivElement | null>,
  leftInset: number,
  sizeRef: WorkbenchCanvasProps['canvasSizeRef']
) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const surface = surfaceRef.current
    if (!surface) return
    const measure = () => {
      const next = {
        width: Math.max(0, surface.clientWidth - leftInset),
        height: surface.clientHeight
      }
      setSize((current) =>
        current.width === next.width && current.height === next.height ? current : next
      )
      if (sizeRef) sizeRef.current = next
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(surface)
    return () => observer.disconnect()
  }, [leftInset, sizeRef, surfaceRef])
  return size
}
