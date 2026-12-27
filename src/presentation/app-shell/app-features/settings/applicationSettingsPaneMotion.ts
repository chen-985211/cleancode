import { useLayoutEffect, useRef } from 'react'

import { usePrefersReducedMotion } from '../../../shared/hooks/usePrefersReducedMotion'

export type ApplicationSettingsPane = (typeof applicationSettingsPaneOrder)[number]

export const applicationSettingsPaneOrder = [
  'general',
  'appearance',
  'shortcuts',
  'notify',
  'workspace',
  'terminal',
  'agents',
  'mcp',
  'diagnostics',
  'about'
] as const

export function useApplicationSettingsPaneMotion(activePane: ApplicationSettingsPane) {
  const layer = useRef<HTMLDivElement>(null)
  const previousPane = useRef(activePane)
  const reducedMotion = usePrefersReducedMotion()

  // Opening settings already animates the entire surface. Only animate category changes.
  useLayoutEffect(() => {
    const changed = previousPane.current !== activePane
    previousPane.current = activePane
    layer.current?.toggleAttribute('data-pane-enter', changed && !reducedMotion)
  }, [activePane, reducedMotion])

  return layer
}
