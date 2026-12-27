import { useLayoutEffect, useRef, useState } from 'react'
import type { SearchDestination } from './settingsSearchIndex'

// The destination may mount after the selection (pane transition or project load).
// Only the live layer can receive focus, and subsequent user input always wins.
export function useSettingsSearchTarget(isOpen: boolean) {
  const content = useRef<HTMLElement>(null)
  const [destination, setDestination] = useState<SearchDestination | null>(null)
  useLayoutEffect(() => {
    const host = content.current
    if (!host || !isOpen || !destination) return
    const { pane, item } = destination
    let focused: HTMLElement | undefined
    const observer = new MutationObserver(locate)
    function locate() {
      const layer = host?.querySelector<HTMLElement>(
        `[data-application-settings-pane="${pane}"][data-application-settings-pane-role="current"]`
      )
      if (!layer) return
      const row = item ? layer.querySelector<HTMLElement>(`[data-setting="${item}"]`) : null
      if (item && !row && layer.querySelector('[aria-busy="true"]')) return
      observer.disconnect()
      focused = row ?? layer
      focused.tabIndex = -1
      focused.focus({ preventScroll: true })
      if (row) {
        const rect = row.getBoundingClientRect()
        const bounds = layer.getBoundingClientRect()
        if (rect.top < bounds.top || rect.bottom > bounds.bottom) {
          layer.scrollTop += rect.top - bounds.top - Math.max(0, (bounds.height - rect.height) / 2)
        }
        row.dataset.searchMatch = 'true'
      } else layer.scrollTop = 0
    }
    observer.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-busy']
    })
    locate()
    const cancel = () => setDestination(null)
    document.addEventListener('pointerdown', cancel, true)
    document.addEventListener('keydown', cancel, true)
    document.addEventListener('wheel', cancel, true)
    return () => {
      observer.disconnect()
      document.removeEventListener('pointerdown', cancel, true)
      document.removeEventListener('keydown', cancel, true)
      document.removeEventListener('wheel', cancel, true)
      if (focused) {
        focused.removeAttribute('tabindex')
        delete focused.dataset.searchMatch
      }
    }
  }, [isOpen, destination])
  return { content, setDestination }
}
