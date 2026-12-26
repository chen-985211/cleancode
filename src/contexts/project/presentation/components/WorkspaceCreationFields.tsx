import { useId, useState } from 'react'
import {
  normalizeWorkspaceCreation,
  type WorkspaceDefaults
} from '../../application/dto/WorkspaceInitializationDetails'
import { ChoiceSelect } from '../../../../presentation/shared/components/ChoiceSelect'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { WorkspaceCopyFiles } from './WorkspaceCopyFiles'
import './WorkspaceCreationFields.css'

type Creation = NonNullable<WorkspaceDefaults['creation']>
const prefixes = ['', 'feat/', 'fix/']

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
  const [editingPrefix, setEditingPrefix] = useState(false)
  const custom = editingPrefix || !prefixes.includes(creation.prefix)
  const [prefix, setPrefix] = useState(creation.prefix)
  const [invalid, setInvalid] = useState(false)
  const prefixError = useId()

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

  function editPrefix(value: string) {
    setPrefix(value)
    setInvalid(!save({ prefix: value }))
  }

  const locationLabel = t('settings.creation.location')
  const baseLabel = t('settings.creation.base')
  const prefixLabel = t('settings.creation.prefix')
  return (
    <>
      <section className="workspace-creation">
        <h3 className="settings-group-title">{t('settings.creation.options')}</h3>
        <div className="settings-group-surface">
          <div className="pref-row">
            <div>
              <strong>{locationLabel}</strong>
              <p>
                {t(
                  creation.location === 'home'
                    ? 'settings.creation.homeHelp'
                    : 'settings.creation.nearHelp'
                )}
              </p>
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
          <div className="pref-row">
            <div>
              <strong>{baseLabel}</strong>
              <p>{t('settings.creation.baseHelp')}</p>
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
          <div className="pref-row">
            <div>
              <strong>{prefixLabel}</strong>
              {invalid && (
                <p className="workspace-defaults-error" id={prefixError} role="alert">
                  {t('settings.creation.invalidPrefix')}
                </p>
              )}
            </div>
            <div className="workspace-prefix">
              <ChoiceSelect
                label={prefixLabel}
                value={custom ? 'custom' : creation.prefix}
                pointerPolicy="passthrough"
                options={[
                  ...prefixes.map((value) => ({
                    value,
                    label: value || t('settings.creation.noPrefix')
                  })),
                  { value: 'custom', label: t('settings.creation.custom') }
                ]}
                onChange={(value) => {
                  setEditingPrefix(value === 'custom')
                  if (value !== 'custom') editPrefix(value)
                }}
              />
              {custom && (
                <input
                  autoFocus={editingPrefix}
                  onFocus={(event) => event.currentTarget.select()}
                  aria-label={t('settings.creation.customPrefix')}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? prefixError : undefined}
                  value={prefix}
                  maxLength={128}
                  placeholder={t('settings.creation.prefixExample')}
                  spellCheck={false}
                  onChange={(event) => editPrefix(event.currentTarget.value)}
                />
              )}
            </div>
          </div>
        </div>
      </section>
      <WorkspaceCopyFiles
        projectDirectory={projectDirectory}
        files={creation.files}
        onSave={(files) => save({ files })}
      />
    </>
  )
}
