import type { ReactNode } from 'react'

import {
  useApplicationSettingsPaneMotion,
  type ApplicationSettingsPane
} from './applicationSettingsPaneMotion'

interface ApplicationSettingsPaneTransitionProps {
  readonly activePane: ApplicationSettingsPane
  readonly children: ReactNode
}

export function ApplicationSettingsPaneTransition({
  activePane,
  children
}: ApplicationSettingsPaneTransitionProps) {
  const layer = useApplicationSettingsPaneMotion(activePane)

  return (
    <div className="application-settings-pane-transition">
      <div
        key={activePane}
        ref={layer}
        className="application-settings-pane-transition__layer"
        data-application-settings-pane={activePane}
        data-application-settings-pane-role="current"
      >
        {children}
      </div>
    </div>
  )
}
