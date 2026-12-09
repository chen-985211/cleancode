import { useLayoutEffect, useState } from 'react'
import type { RightPanelSize } from '../../../../../presentation/shared/components/RightPanelResizeHandle'

const defaultFilePanelRatio = 0.4
const defaultFileTreeWidth = 250

export interface WorkspaceFilesSize {
  readonly panel: RightPanelSize
  readonly tree: Pick<RightPanelSize, 'width' | 'onResize' | 'onReset'>
}

export function useWorkspaceFilesSize(
  shell: Element | null,
  minimumCanvasWidth = 0
): WorkspaceFilesSize {
  const [preferredRatio, setPreferredRatio] = useState(defaultFilePanelRatio)
  const [preferredTreeWidth, setPreferredTreeWidth] = useState(defaultFileTreeWidth)
  const [bounds, setBounds] = useState({ windowWidth: 0, maxWidth: 0 })

  useLayoutEffect(() => {
    if (!shell) return
    const navigation = shell.querySelector<HTMLElement>('.project-sidebar-column')
    const measure = () => {
      const windowWidth = shell.clientWidth
      const navigationWidth = Math.ceil(navigation?.getBoundingClientRect().width ?? 0)
      const maxWidth = Math.max(
        0,
        windowWidth - navigationWidth - Math.max(336, minimumCanvasWidth)
      )
      setBounds((previous) =>
        previous.windowWidth === windowWidth && previous.maxWidth === maxWidth
          ? previous
          : { windowWidth, maxWidth }
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(shell)
    if (navigation) observer.observe(navigation)
    return () => observer.disconnect()
  }, [shell, minimumCanvasWidth])

  const minWidth = Math.min(280, bounds.maxWidth)
  const preferredWidth = Math.round(bounds.windowWidth * preferredRatio)
  const panelWidth = Math.min(bounds.maxWidth, Math.max(minWidth, preferredWidth))

  return {
    panel: {
      width: panelWidth,
      minWidth,
      maxWidth: bounds.maxWidth,
      onResize: (width) => {
        if (bounds.windowWidth > 0) setPreferredRatio(width / bounds.windowWidth)
      },
      onReset: () => setPreferredRatio(defaultFilePanelRatio)
    },
    tree: {
      width: preferredTreeWidth,
      onResize: setPreferredTreeWidth,
      onReset: () => setPreferredTreeWidth(defaultFileTreeWidth)
    }
  }
}
