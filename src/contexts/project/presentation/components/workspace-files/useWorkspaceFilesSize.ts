import { useLayoutEffect, useState } from 'react'
import type { RightPanelSize } from '../../../../../presentation/shared/components/RightPanelResizeHandle'

export function useWorkspaceFilesSize(shell: Element | null): RightPanelSize {
  const [preferredWidth, setPreferredWidth] = useState<number | null>(null)
  const [bounds, setBounds] = useState({ defaultWidth: 0, maxWidth: 0 })

  useLayoutEffect(() => {
    if (!shell) return
    const navigation = shell.querySelector<HTMLElement>('.project-sidebar-column')
    const measure = () => {
      const defaultWidth = Math.min(1040, Math.round(shell.clientWidth * 0.52))
      const maxWidth = Math.max(0, shell.clientWidth - (navigation?.offsetWidth ?? 0) - 336)
      setBounds((previous) =>
        previous.defaultWidth === defaultWidth && previous.maxWidth === maxWidth
          ? previous
          : { defaultWidth, maxWidth }
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(shell)
    if (navigation) observer.observe(navigation)
    return () => observer.disconnect()
  }, [shell])

  const minWidth = Math.min(280, bounds.maxWidth)
  return {
    width: Math.min(bounds.maxWidth, Math.max(minWidth, preferredWidth ?? bounds.defaultWidth)),
    minWidth,
    maxWidth: bounds.maxWidth,
    onResize: setPreferredWidth,
    onReset: () => setPreferredWidth(null)
  }
}
