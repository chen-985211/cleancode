import type { WorkspaceDefaultsAutosave } from './WorkspaceDefaultsAutosave'
import { useId, useState } from 'react'
import { PreferenceRow } from '../app-features/settings/PreferenceRow'
import { WorkspaceDefaultsProjectPicker } from '../../../contexts/project/presentation/components/WorkspaceDefaultsProjectPicker'
import type { WorkspaceInitializationSnapshot } from '../../../contexts/project/application/dto/WorkspaceInitializationDetails'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'
import { WorkspaceDefaultsDialogLoader } from './WorkspaceDefaultsControls'
import { useI18n } from '../../i18n/useI18n'

export function WorkspaceDefaultsSettingsPane({
  autosaveStore,
  workbenches,
  currentProjectId,
  onResume,
  onCancel
}: {
  readonly autosaveStore: WorkspaceDefaultsAutosave
  readonly workbenches: readonly WorkbenchSnapshot[]
  readonly currentProjectId?: string
  readonly onResume: (
    workbench: WorkbenchSnapshot,
    operation: WorkspaceInitializationSnapshot
  ) => Promise<void>
  readonly onCancel: (operation: WorkspaceInitializationSnapshot) => Promise<void>
}) {
  const { t } = useI18n()
  const scopeId = useId()
  const [selectedId, setSelectedId] = useState(currentProjectId)
  const selected = workbenches.find((item) => item.project.id === selectedId) ?? workbenches[0]
  return (
    <div className="workspace-defaults-settings-pane">
      {selected && window.cleancode?.getWorkspaceDefaults ? (
        <>
          <header className="settings-group-surface">
            <PreferenceRow
              title={t('workspaceDefaults.project')}
              description={t('workspaceDefaults.description')}
              descriptionId={scopeId}
            >
              <WorkspaceDefaultsProjectPicker
                projects={workbenches.map((workbench) => workbench.project)}
                selected={selected.project}
                descriptionId={scopeId}
                onSelect={setSelectedId}
              />
            </PreferenceRow>
          </header>
          <WorkspaceDefaultsDialogLoader
            key={selected.project.id}
            autosaveStore={autosaveStore}
            workbench={selected}
            onResume={(operation) => onResume(selected, operation)}
            onCancel={onCancel}
          />
        </>
      ) : (
        <p className="workspace-defaults-description">{t('workspaceDefaults.noProjects')}</p>
      )}
    </div>
  )
}
