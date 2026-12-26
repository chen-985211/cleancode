import { useState } from 'react'
import {
  inputPreferences,
  setInputPreference
} from '../../../../contexts/run/presentation/terminal-surface/inputPreferences'
import { PreferenceSelect, PreferenceToggle, PreferenceGroup } from './PreferenceRow'
import { useDesktopPreferences } from './useDesktopPreferences'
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
  const desktop = useDesktopPreferences()

  return (
    <div className="terminal-settings-pane">
      <header className="terminal-settings-pane__header">
        <h2>{t('settings.terminal.title')}</h2>
      </header>
      <TerminalDisplayPreferences
        shell={desktop.data.shell === 'auto' ? t('settings.term.auto') : desktop.data.shell}
      />
      <TerminalInputSettings {...desktop} />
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

function TerminalInputSettings({
  data,
  update,
  pending,
  available,
  failed
}: ReturnType<typeof useDesktopPreferences>) {
  const { t } = useI18n()
  const [value, setValue] = useState(inputPreferences)
  const shells = /Win/.test(navigator.platform)
    ? (['pwsh.exe', 'powershell.exe', 'cmd.exe'] as const)
    : (['zsh', 'bash', 'fish', 'sh'] as const)
  return (
    <PreferenceGroup title={t('settings.term.input')}>
      {available && (
        <fieldset className="prefs-fields" disabled={pending}>
          <PreferenceSelect
            title={t('settings.term.shell')}
            description={t('settings.term.shellHint')}
            value={data.shell}
            change={(shell) => void update({ shell })}
            choices={[['auto', t('settings.term.auto')], ...shells.map((id) => [id, id] as const)]}
          />
        </fieldset>
      )}
      {failed && <p role="alert">{t('settings.saveError')}</p>}
      {(['copy', 'paste', 'confirm'] as const).map((key) => (
        <PreferenceToggle
          key={key}
          title={t(`settings.term.${key}`)}
          checked={value[key]}
          change={(enabled) => setValue(setInputPreference({ [key]: enabled }))}
        />
      ))}
    </PreferenceGroup>
  )
}
