import { useState } from 'react'
import { RobotIcon } from '@phosphor-icons/react/dist/csr/Robot'
import { SquaresFourIcon } from '@phosphor-icons/react/dist/csr/SquaresFour'
import { TerminalCommandIcon } from '../../../../presentation/shared/components/TerminalCommandIcon'
import { ApplicationSettingsSwitch } from '../../../../presentation/shared/components/ApplicationSettingsSwitch'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import type { WorkspaceDefaults } from '../../application/dto/WorkspaceInitializationDetails'
import type { WorkspaceDefaultsCatalog } from './WorkspaceDefaultsContents'

const previewKey = 'cleancode.workspace-preview'
function previewEnabled() {
  try {
    return localStorage.getItem(previewKey) !== 'off'
  } catch {
    return true
  }
}
export function WorkspacePreview({
  projectDirectory,
  defaults,
  providers,
  templates
}: WorkspaceDefaultsCatalog & { defaults: WorkspaceDefaults; projectDirectory?: string }) {
  const { t } = useI18n()
  const [visible, setVisible] = useState(previewEnabled)
  const label = t('settings.creation.preview')
  const creation = defaults.creation
  const project =
    projectDirectory?.split(/[\\/]/).filter(Boolean).at(-1) ?? t('settings.creation.project')
  function toggle() {
    setVisible(!visible)
    try {
      localStorage.setItem(previewKey, visible ? 'off' : 'on')
    } catch {
      // Showing a preview is independent from saving project defaults.
    }
  }
  return (
    <div className="workspace-preview settings-group-surface">
      {visible && (
        <div
          className="workspace-preview-board"
          role="region"
          aria-label={t('settings.creation.previewTitle')}
        >
          <div className="workspace-preview-tiles">
            {defaults.agents.length === 0 && defaults.templates.length === 0 && (
              <span>
                <SquaresFourIcon aria-hidden size={21} />
                {t('settings.creation.blank')}
              </span>
            )}
            {defaults.agents.map(({ providerId, count }) => (
              <div key={providerId}>
                <RobotIcon aria-hidden size={18} />
                {providers.find((provider) => provider.id === providerId)?.name ??
                  providerId} × {count}
              </div>
            ))}
            {defaults.templates.map(({ templateId, runAfterPlacement, addToQuickExecution }) => (
              <div key={templateId}>
                <TerminalCommandIcon aria-hidden size={18} />
                {templates.find((template) => template.id === templateId)?.name ?? templateId}
                {(runAfterPlacement || addToQuickExecution) && (
                  <small>
                    {[
                      runAfterPlacement && t('workspaceDefaults.runHint'),
                      addToQuickExecution && t('settings.creation.quick')
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                )}
              </div>
            ))}
          </div>
          <code>
            {creation?.location === 'home' ? '~/.cleancode/worktrees/' : '../worktrees/'}
            {project}/{creation?.prefix}
            {t('settings.creation.example')}
          </code>
          <span>
            {t(creation?.base === 'local' ? 'settings.creation.local' : 'settings.creation.remote')}{' '}
            · {t('settings.creation.count', { count: creation?.files.length ?? 0 })}
          </span>
        </div>
      )}
      <div className="workspace-creation-row">
        <div>
          <strong>{label}</strong>
          <small>{t('settings.creation.previewHelp')}</small>
        </div>
        <ApplicationSettingsSwitch checked={visible} label={label} onClick={toggle} />
      </div>
    </div>
  )
}
