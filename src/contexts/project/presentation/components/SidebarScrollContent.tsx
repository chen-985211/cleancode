import { useLayoutEffect, useRef, type ReactNode } from 'react'

// Keep scrolling, focus navigation and wheel/touch inertia on the native viewport.
// Only the thumb is custom: even a list one row too long leaves room to drag.
export function SidebarScrollContent({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const rows = content.current!
    const viewport = rows.parentElement!
    const rail = track.current!
    const handle = thumb.current!
    if (typeof ResizeObserver === 'undefined') return
    let travelPerPixel = 0
    let grabOffset = 0
    const scroll = () => {
      handle.style.transform = `translateY(${viewport.scrollTop * travelPerPixel}px)`
    }
    const layout = () => {
      const height = viewport.clientHeight
      const length = Math.max(0, height - 6)
      // An old, taller track can itself contribute to scrollHeight after a style change.
      rail.style.height = `${length}px`
      const range = viewport.scrollHeight - height
      rail.hidden = range <= 0 || length < 32
      if (rail.hidden) return
      const size = Math.max(24, Math.min(length * 0.3, (length * height) / viewport.scrollHeight))
      travelPerPixel = (length - size) / range
      handle.style.height = `${size}px`
      scroll()
    }
    const move = (event: PointerEvent) => {
      if (!rail.hasPointerCapture(event.pointerId) || !travelPerPixel) return
      viewport.scrollTop =
        (event.clientY - rail.getBoundingClientRect().top - grabOffset) / travelPerPixel
    }
    const start = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return
      event.preventDefault()
      const box = handle.getBoundingClientRect()
      const y = event.clientY - box.top
      grabOffset = y >= 0 && y <= box.height ? y : box.height / 2
      rail.setPointerCapture(event.pointerId)
      move(event)
    }
    const observer = new ResizeObserver(layout)
    observer.observe(rows)
    observer.observe(viewport)
    viewport.addEventListener('scroll', scroll, { passive: true })
    rail.addEventListener('pointerdown', start)
    rail.addEventListener('pointermove', move)
    return () => {
      observer.disconnect()
      viewport.removeEventListener('scroll', scroll)
      rail.removeEventListener('pointerdown', start)
      rail.removeEventListener('pointermove', move)
    }
  }, [])
  return (
    <>
      <div className="sidebar-scrollbar" aria-hidden="true">
        <div ref={track} className="sidebar-scrollbar__track" hidden>
          <span ref={thumb} className="sidebar-scrollbar__thumb" />
        </div>
      </div>
      <div className="sidebar-scroll-content" ref={content}>
        {children}
      </div>
    </>
  )
}
