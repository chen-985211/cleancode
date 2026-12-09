import { useEffect, useState, type RefObject } from 'react'
import type { WorkbenchCanvasProps } from '../workbenchCanvasProps'

export function useWorkbenchCanvasSize(
  surfaceRef: RefObject<HTMLDivElement | null>,
  leftInset: number,
  sizeRef: WorkbenchCanvasProps['canvasSizeRef']
) {
  const [layout, setLayout] = useState({ canvasSize: { width: 0, height: 0 }, workbenchWidth: 0 })
  useEffect(() => {
    const surface = surfaceRef.current
    if (!surface) return
    const shell = surface.closest<HTMLElement>('.app-shell') ?? surface
    const measure = () => {
      const canvasSize = {
        width: Math.max(0, surface.clientWidth - leftInset),
        height: surface.clientHeight
      }
      // Size the drawer against the space available before it takes its column.
      const workbenchWidth = Math.max(0, shell.clientWidth - leftInset)
      setLayout((current) =>
        current.canvasSize.width === canvasSize.width &&
        current.canvasSize.height === canvasSize.height &&
        current.workbenchWidth === workbenchWidth
          ? current
          : { canvasSize, workbenchWidth }
      )
      if (sizeRef) sizeRef.current = canvasSize
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(surface)
    observer.observe(shell)
    return () => observer.disconnect()
  }, [leftInset, sizeRef, surfaceRef])
  return layout
}
