import { useLayoutEffect, useState, type RefObject } from 'react'

interface SidebarPopoverPosition {
  readonly left: number
  readonly side: 'bottom' | 'top'
  readonly top: number
}

export function useSidebarPopoverPosition(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  popoverRef: RefObject<HTMLElement | null>,
  align: 'start' | 'end' = 'start'
) {
  const [position, setPosition] = useState<SidebarPopoverPosition | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const anchor = anchorRef.current
    const menu = popoverRef.current
    if (!anchor || !menu) return
    const update = () => {
      setPosition(
        resolveSidebarPopoverPosition({
          align,
          menuHeight: menu.offsetHeight,
          menuWidth: menu.offsetWidth,
          triggerRect: anchor.getBoundingClientRect(),
          viewportHeight: window.innerHeight,
          viewportWidth: window.innerWidth
        })
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(menu)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, align, anchorRef, popoverRef])
  return position
}

function resolveSidebarPopoverPosition(input: {
  readonly align: 'start' | 'end'
  readonly menuHeight: number
  readonly menuWidth: number
  readonly triggerRect: DOMRect
  readonly viewportHeight: number
  readonly viewportWidth: number
}): SidebarPopoverPosition {
  const viewportPadding = 8
  const gap = 6
  const horizontalOffset = 4
  const availableBelow = input.viewportHeight - viewportPadding - input.triggerRect.bottom - gap
  const availableAbove = input.triggerRect.top - viewportPadding - gap
  const opensAbove =
    input.menuHeight > availableBelow &&
    (input.menuHeight <= availableAbove || availableAbove > availableBelow)
  const preferredLeft =
    input.align === 'end'
      ? input.triggerRect.right - input.menuWidth
      : input.triggerRect.left - horizontalOffset
  const preferredTop = opensAbove
    ? input.triggerRect.top - gap - input.menuHeight
    : input.triggerRect.bottom + gap
  const maximumLeft = Math.max(
    viewportPadding,
    input.viewportWidth - input.menuWidth - viewportPadding
  )
  const maximumTop = Math.max(
    viewportPadding,
    input.viewportHeight - input.menuHeight - viewportPadding
  )

  return {
    left: Math.min(Math.max(viewportPadding, preferredLeft), maximumLeft),
    side: opensAbove ? 'top' : 'bottom',
    top: Math.min(Math.max(viewportPadding, preferredTop), maximumTop)
  }
}
