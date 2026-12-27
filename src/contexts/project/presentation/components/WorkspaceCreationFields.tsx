import { BranchPrefixPicker } from './BranchPrefixPicker'
import {
  normalizeWorkspaceCreation,
  type WorkspaceDefaults
} from '../../application/dto/WorkspaceInitializationDetails'
import { ChoiceSelect } from '../../../../presentation/shared/components/ChoiceSelect'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { WorkspaceCopyFiles } from './WorkspaceCopyFiles'
import './WorkspaceCreationFields.css'

type Creation = NonNullable<WorkspaceDefaults['creation']>

export function WorkspaceCreationFields({
  projectDirectory,
  defaults,
  onChange
}: {
  readonly projectDirectory?: string
  readonly defaults: WorkspaceDefaults
  readonly onChange: (defaults: WorkspaceDefaults) => void
}) {
  const { t } = useI18n()
  const creation: Creation = defaults.creation ?? {
    prefix: '',
    location: 'nearby',
    base: 'remote',
    files: []
  }
  const custom = normalizeWorkspaceCreation(creation).customPrefixes ?? []

  // Only validate one draft at a time. An unfinished field must not block the others.
  function save(change: Partial<Creation>) {
    let parsed: Creation
    try {
      parsed = normalizeWorkspaceCreation({ ...creation, ...change })
    } catch {
      return false
    }
    onChange({ ...defaults, creation: parsed })
    return true
  }

  const locationLabel = t('settings.creation.location')
  const baseLabel = t('settings.creation.base')
  const prefixLabel = t('settings.creation.prefix')
  return (
    <div
      className="workspace-creation settings-group-surface"
      role="group"
      aria-label={t('settings.creation.options')}
    >
      <div className="pref-row" data-setting="settings.creation.location">
        <div>
          <strong>{locationLabel}</strong>
        </div>
        <ChoiceSelect
          label={locationLabel}
          value={creation.location}
          pointerPolicy="passthrough"
          options={[
            { value: 'nearby', label: t('settings.creation.near') },
            { value: 'home', label: t('settings.creation.home') }
          ]}
          onChange={(value) => save({ location: value === 'home' ? 'home' : 'nearby' })}
        />
      </div>
      <div className="pref-row" data-setting="settings.creation.base">
        <div>
          <strong>{baseLabel}</strong>
        </div>
        <ChoiceSelect
          label={baseLabel}
          value={creation.base}
          pointerPolicy="passthrough"
          options={[
            { value: 'remote', label: t('settings.creation.remote') },
            { value: 'local', label: t('settings.creation.local') }
          ]}
          onChange={(value) => save({ base: value === 'local' ? 'local' : 'remote' })}
        />
      </div>
      <div className="pref-row" data-setting="settings.creation.prefix">
        <div>
          <strong>{prefixLabel}</strong>
        </div>
        <BranchPrefixPicker
          label={prefixLabel}
          selected={creation.prefix}
          custom={custom}
          onSave={(prefix, customPrefixes) => save({ prefix, customPrefixes })}
        />
      </div>
      <WorkspaceCopyFiles
        projectDirectory={projectDirectory}
        files={creation.files}
        onSave={(files) => save({ files })}
      />
    </div>
  )
}
