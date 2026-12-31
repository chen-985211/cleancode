import { useSyncExternalStore } from 'react'
import type { MessageKey } from '../../../i18n/messages'
import { useI18n } from '../../../i18n/useI18n'
import {
  localPreferenceFailures,
  type LocalPreference
} from '../../../shared/localPreferenceWrites'
import type { ApplicationSettingsPane } from './applicationSettingsPaneMotion'

const labels = {
  language: ['general', 'settings.language'],
  theme: ['appearance', 'theme.section'],
  interface: ['appearance', 'settings.appearance.title'],
  projectSidebar: ['appearance', 'sidebar.label'],
  todo: ['appearance', 'todo.settings'],
  nodeFocus: ['appearance', 'settings.canvas.nodeFocus'],
  blankZoom: ['appearance', 'settings.canvas.zoomOnBlankClick'],
  follow: ['appearance', 'settings.canvas.followQuickExecutionTarget'],
  visualNoise: ['appearance', 'settings.canvas.reduceVisualNoise'],
  notifications: ['notify', 'settings.notify.title'],
  shortcuts: ['shortcuts', 'settings.shortcuts.title'],
  terminalDisplay: ['terminal', 'settings.term.type'],
  terminalInput: ['terminal', 'settings.term.input'],
  scrollback: ['terminal', 'settings.terminal.scrollback'],
  workflow: ['terminal', 'settings.terminal.workflowBuild']
} satisfies Record<LocalPreference, [ApplicationSettingsPane, MessageKey]>

export function PreferenceSaveNotice({ pane }: { pane: ApplicationSettingsPane }) {
  const { t, locale } = useI18n()
  const failed = useSyncExternalStore(
    localPreferenceFailures.subscribe,
    localPreferenceFailures.snapshot
  )
  const keys = failed.filter((key) => labels[key][0] === pane)
  if (!keys.length) return null
  const names = new Intl.ListFormat(locale, { style: 'short' }).format(
    keys.map((key) => t(labels[key][1]))
  )
  return (
    <div className="settings-save-notice" role="alert">
      <span>{t('settings.sessionOnly', { names })}</span>
      <button
        type="button"
        className="settings-action"
        onClick={() => localPreferenceFailures.retry(keys)}
      >
        {t('settings.retry')}
      </button>
    </div>
  )
}
