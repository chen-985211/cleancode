import { useCallback, useLayoutEffect, useState, type MouseEvent, type RefObject } from 'react'

export interface SidebarPoint {
  readonly x: number
  readonly y: number
}

// Keyboard and assistive activation have no pointer. Never reuse a previous click.
export function useSidebarPopup<T extends string>() {
  const [state, setState] = useState<{ popup: T; point?: SidebarPoint } | null>(null)
  const setPopup = useCallback((popup: T | null, event?: MouseEvent) => {
    const point =
      event && (event.detail || event.clientX || event.clientY)
        ? { x: event.clientX, y: event.clientY }
        : undefined
    setState(popup === null ? null : { popup, point })
  }, [])
  return { popup: state?.popup ?? null, point: state?.point, setPopup }
}

interface SidebarPopoverPosition {
  readonly left: number
  readonly side: 'bottom' | 'top'
  readonly top: number
  readonly transformOrigin: string
}

export function useSidebarPopoverPosition(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  popoverRef: RefObject<HTMLElement | null>,
  align: 'start' | 'end' = 'start',
  point?: SidebarPoint
) {
  const [position, setPosition] = useState<SidebarPopoverPosition | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const anchor = anchorRef.current
    const menu = popoverRef.current
    if (!anchor || !menu) return
    // Keep the search field in place when filtering shortens a menu near the window edge.
    let height = 0
    const update = () => {
      const width = menu.offsetWidth
      height = Math.max(height, menu.offsetHeight)
      const rect = point
        ? { left: point.x, right: point.x, top: point.y, bottom: point.y }
        : anchor.getBoundingClientRect()
      const x = align === 'end' ? rect.right : rect.left
      const gap = point ? 0 : 6
      const below = rect.bottom + gap
      const above = rect.top - gap
      const padding = 8
      const right = window.innerWidth - padding
      const bottom = window.innerHeight - padding
      const flipX = point ? x + width > right && x - padding > right - x : align === 'end'
      const flipY = below + height > bottom && above - padding > bottom - below
      const left = Math.max(padding, Math.min(right - width, flipX ? x - width : x))
      const top = Math.max(padding, Math.min(bottom - height, flipY ? above - height : below))
      setPosition({
        left,
        top,
        side: flipY ? 'top' : 'bottom',
        transformOrigin: `${Math.max(0, Math.min(width, x - left))}px ${flipY ? '100%' : '0%'}`
      })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(menu)
    const followAnchor = (event: Event) => {
      if (event.target instanceof Node && menu.contains(event.target)) return
      update()
    }
    window.addEventListener('resize', update)
    if (!point) window.addEventListener('scroll', followAnchor, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', followAnchor, true)
    }
  }, [open, align, anchorRef, popoverRef, point])
  return position
}
