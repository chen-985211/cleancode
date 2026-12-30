import { useLayoutEffect, useRef } from 'react'
import type { ProjectStyle } from '../view-models/useProjectSidebarPreferences'

// Keep the live list mounted. Entering from Sessions already has its own transition.
export function useProjectStyleMotion(style: ProjectStyle | null) {
  const panel = useRef<HTMLDivElement>(null)
  const previous = useRef(style)

  useLayoutEffect(() => {
    const from = previous.current
    previous.current = style
    const node = panel.current
    if (!node) return
    if (!from || !style || from === style) {
      node.removeAttribute('data-style-enter')
      return
    }

    // A second choice changes the live content without restarting the fade.
    node.setAttribute('data-style-enter', '')
    const finish = (event: AnimationEvent) => {
      if (event.target === node) node.removeAttribute('data-style-enter')
    }
    node.addEventListener('animationend', finish)
    return () => node.removeEventListener('animationend', finish)
  }, [style])

  return panel
}
