import { useLayoutEffect, useState } from 'react'

export function useStatusbarMinimumWidth(quickControls: HTMLElement | null): number {
  const [minimumWidth, setMinimumWidth] = useState(0)

  useLayoutEffect(() => {
    const bar = quickControls?.closest<HTMLElement>('.app-shell__statusbar')
    if (!bar || !quickControls) return
    const actions =
      quickControls.closest<HTMLElement>('.app-shell__statusbar-actions') ?? quickControls
    const measure = () => {
      const path = bar.querySelector<HTMLElement>('.status-path')
      if (!path) {
        setMinimumWidth(0)
        return
      }
      // The path can give up all its text width. Its offset includes the controls before it.
      const row = getComputedStyle(bar)
      const label = getComputedStyle(path)
      const pathChrome =
        path.offsetWidth - path.clientWidth + px(label.paddingLeft) + px(label.paddingRight)
      const rowChrome =
        bar.offsetWidth - bar.clientWidth + px(row.left) + px(row.right) + px(row.paddingRight)
      setMinimumWidth(
        Math.ceil(
          path.offsetLeft + pathChrome + px(row.columnGap) + actions.offsetWidth + rowChrome
        )
      )
    }
    const resize = new ResizeObserver(measure)
    const observeControls = () => {
      resize.disconnect()
      for (const item of bar.children) {
        if (!item.matches('.status-path, .canvas-statusbar-glass')) resize.observe(item)
      }
      measure()
    }
    // Project changes may replace the left controls. Only intrinsic control sizes affect the limit.
    const children = new MutationObserver(observeControls)
    children.observe(bar, { childList: true })
    observeControls()
    return () => {
      resize.disconnect()
      children.disconnect()
    }
  }, [quickControls])

  return minimumWidth
}

function px(value: string): number {
  return Number.parseFloat(value) || 0
}
