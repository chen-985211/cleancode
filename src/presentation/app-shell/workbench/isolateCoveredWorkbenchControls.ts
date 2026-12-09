import { acquireSurfaceIsolationLease } from '../../shared/motion/surfaceIsolation'

export function isolateCoveredWorkbenchControls(
  dock: HTMLElement,
  filesPanel: HTMLElement
): () => void {
  const leases = new Map<HTMLElement, () => void>()

  function update() {
    const { left, right } = dock.getBoundingClientRect()
    const tabList = filesPanel.querySelector('[role="tablist"]')
    const tabListLeft = tabList?.getBoundingClientRect().left ?? left
    const covered = new Set<HTMLElement>()
    const candidates = filesPanel.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex]'
    )
    for (const control of candidates) {
      const box = control.getBoundingClientRect()
      // A scrolled tab can extend left of the drawer while the strip clips that entire portion.
      const start = tabList?.contains(control) ? Math.max(box.left, tabListLeft) : box.left
      if (box.width > 0 && start >= left && box.right <= right) covered.add(control)
    }
    for (const [control, release] of leases) {
      if (!covered.has(control)) {
        release()
        leases.delete(control)
      }
    }
    for (const control of covered) {
      if (!leases.has(control)) leases.set(control, acquireSurfaceIsolationLease([control]))
    }
  }

  const resize = new ResizeObserver(update)
  resize.observe(dock)
  resize.observe(filesPanel)
  const mutations = new MutationObserver(update)
  mutations.observe(filesPanel, {
    childList: true,
    subtree: true,
    attributeFilter: ['hidden', 'style']
  })
  filesPanel.addEventListener('scroll', update, true)
  update()
  return () => {
    resize.disconnect()
    mutations.disconnect()
    filesPanel.removeEventListener('scroll', update, true)
    for (const release of leases.values()) release()
  }
}
