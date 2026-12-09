import { useId, useLayoutEffect, useRef } from 'react'

import { createCanvasStatusbarLensMap } from './canvasStatusbarGlassLens'

export function CanvasStatusbarGlass() {
  const filterId = `canvas-statusbar-glass-${useId()}`
  const surfaceRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<SVGFEImageElement>(null)

  useLayoutEffect(() => {
    const surface = surfaceRef.current
    const map = mapRef.current
    if (!surface || !map || !globalThis.CSS?.supports?.('backdrop-filter', 'url("#lens")')) {
      return undefined
    }

    const statusbar = surface.closest<HTMLElement>('.app-shell__statusbar')
    const shell = statusbar?.closest<HTMLElement>('.app-shell')
    const transparency = window.matchMedia?.('(prefers-reduced-transparency: reduce)')
    const textures = new Map<string, { size: string; url: string }>()
    const endpoint = () => {
      const state = statusbar?.dataset.projectSidebarMotionState
      const drawer = shell?.dataset.todoDrawerLayout
      if (
        transparency?.matches ||
        state === 'opening' ||
        state === 'closing' ||
        drawer === 'moving'
      ) {
        return null
      }
      return `${state === 'collapsed' ? 'collapsed' : 'expanded'}-${drawer === 'open' ? 'open' : 'closed'}`
    }
    let frame: number | null = null
    const update = (): void => {
      frame = null
      const state = endpoint()
      if (!state) return
      const width = Math.round(surface.clientWidth)
      const height = Math.round(surface.clientHeight)
      if (width <= 0 || height <= 0) return

      const radius = Number.parseFloat(getComputedStyle(surface).borderTopLeftRadius) || 0
      const size = `${width}:${height}:${radius}`
      let texture = textures.get(state)
      if (texture?.size !== size) {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) return
        const image = context.createImageData(width, height)
        image.data.set(createCanvasStatusbarLensMap(width, height, radius))
        context.putImageData(image, 0, 0)
        texture = { size, url: canvas.toDataURL() }
        textures.set(state, texture)
      }
      if (map.getAttribute('href') === texture.url) return
      map.setAttribute('href', texture.url)
      const filterUrl = new URL(`#${filterId}`, document.baseURI).href
      surface.style.setProperty('--cc-statusbar-glass-filter', `url("${filterUrl}")`)
    }
    const scheduleUpdate = (): void => {
      if (frame === null && endpoint()) frame = requestAnimationFrame(update)
    }
    update()
    const observer = new ResizeObserver(scheduleUpdate)
    observer.observe(surface)
    // The spring can settle after the last integer width change.
    const motion = new MutationObserver(scheduleUpdate)
    if (statusbar)
      motion.observe(statusbar, { attributeFilter: ['data-project-sidebar-motion-state'] })
    if (shell) motion.observe(shell, { attributeFilter: ['data-todo-drawer-layout'] })
    transparency?.addEventListener('change', scheduleUpdate)

    return () => {
      observer.disconnect()
      motion.disconnect()
      transparency?.removeEventListener('change', scheduleUpdate)
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [filterId])

  return (
    <div ref={surfaceRef} className="canvas-statusbar-glass" aria-hidden="true">
      <svg className="canvas-statusbar-glass__filters" focusable="false" aria-hidden="true">
        <defs>
          <filter
            id={filterId}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            colorInterpolationFilters="sRGB"
          >
            <feImage
              ref={mapRef}
              href="data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E"
              x="0"
              y="0"
              width="100%"
              height="100%"
              preserveAspectRatio="none"
              result="lensMap"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="lensMap"
              scale="26"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>
    </div>
  )
}
