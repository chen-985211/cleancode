import { useState } from 'react'
import {
  inputPreferences,
  setInputPreference
} from '../../../../contexts/run/presentation/terminal-surface/inputPreferences'
import { PreferenceToggle, PreferenceGroup } from './PreferenceRow'
import { ExecutablePreference } from './ExecutablePreference'
import { TerminalDisplayPreferences } from './TerminalDisplayPreferences'
import type { TerminalScrollbackRows } from '../../../../contexts/run/application/dto/TerminalRuntimeSettings'
import { TerminalScrollbackSettingsSection } from '../../../../contexts/run/presentation/components/TerminalScrollbackSettingsSection'
import type { TerminalWorkflowBuildMode } from './terminalWorkflowBuildPreference'
import { useI18n } from '../../../i18n/useI18n'
import { ElasticSegmentedControl } from '../../../shared/components/ElasticSegmentedControl'

interface TerminalSettingsPaneProps {
  readonly scrollbackRows: TerminalScrollbackRows
  readonly onScrollbackChange: (rows: TerminalScrollbackRows) => void
  readonly terminalWorkflowBuildMode: TerminalWorkflowBuildMode
  readonly onTerminalWorkflowBuildModeChange: (mode: TerminalWorkflowBuildMode) => void
}

export function TerminalSettingsPane({
  scrollbackRows,
  onScrollbackChange,
  terminalWorkflowBuildMode,
  onTerminalWorkflowBuildModeChange
}: TerminalSettingsPaneProps) {
  const { t } = useI18n()

  return (
    <div className="terminal-settings-pane">
      <TerminalDisplayPreferences />
      <TerminalInputSettings />
      <div>
        <div className="settings-group-title">{t('settings.terminal.output')}</div>
        <TerminalScrollbackSettingsSection
          scrollbackRows={scrollbackRows}
          onScrollbackChange={onScrollbackChange}
        />
      </div>
      <div>
        <div className="settings-group-title">{t('settings.terminal.workflow')}</div>
        <section
          className="terminal-settings-group"
          data-setting="settings.terminal.workflowBuild"
          aria-labelledby="terminal-workflow-build-title"
        >
          <h3 id="terminal-workflow-build-title">{t('settings.terminal.workflowBuild')}</h3>
          <ElasticSegmentedControl
            labelledBy="terminal-workflow-build-title"
            describedBy="terminal-workflow-build-description"
            value={terminalWorkflowBuildMode}
            onChange={onTerminalWorkflowBuildModeChange}
            options={(['progressive', 'simultaneous'] as const).map((mode) => ({
              value: mode,
              label: t(`settings.terminal.workflowBuild.${mode}`),
              description: t(`settings.terminal.workflowBuild.${mode}Description`)
            }))}
          />
          <p id="terminal-workflow-build-description" className="terminal-settings-description">
            {t(`settings.terminal.workflowBuild.${terminalWorkflowBuildMode}Description`)}
          </p>
        </section>
      </div>
    </div>
  )
}

function TerminalInputSettings() {
  const [value, setValue] = useState(inputPreferences)
  const api = window.cleancode?.preferences
  return (
    <PreferenceGroup titleKey="settings.term.input">
      {api && (
        <fieldset className="prefs-fields">
          <ExecutablePreference kind="shell" api={api} />
        </fieldset>
      )}
      {(['copy', 'paste', 'confirm'] as const).map((key) => (
        <PreferenceToggle
          key={key}
          titleKey={`settings.term.${key}`}
          checked={value[key]}
          change={(enabled) => setValue(setInputPreference({ [key]: enabled }))}
        />
      ))}
    </PreferenceGroup>
  )
}
