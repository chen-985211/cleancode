import { useId, useState } from 'react'
import {
  normalizeWorkspaceCreation,
  type WorkspaceDefaults
} from '../../application/dto/WorkspaceInitializationDetails'
import { ChoiceSelect } from '../../../../presentation/shared/components/ChoiceSelect'
import { useI18n } from '../../../../presentation/i18n/useI18n'

type Creation = NonNullable<WorkspaceDefaults['creation']>
export function WorkspaceCreationFields({
  defaults,
  onChange
}: {
  defaults: WorkspaceDefaults
  onChange: (defaults: WorkspaceDefaults) => void
}) {
  const { t } = useI18n()
  const creation: Creation = defaults.creation ?? {
    prefix: '',
    location: 'nearby',
    base: 'remote',
    files: []
  }
  const [draft, setDraft] = useState<{ prefix: string; files: string }>({
    prefix: creation.prefix,
    files: creation.files.join('\n')
  })
  const id = useId()
  const [invalid, setInvalid] = useState({ prefix: false, files: false })
  function edit(field: keyof typeof draft, value: string) {
    setDraft((prev) => ({ ...prev, [field]: value }))
    // Validate against the last accepted sibling, not an unrelated unfinished input.
    let parsed: Creation
    try {
      parsed = normalizeWorkspaceCreation({
        ...creation,
        [field]:
          field === 'prefix'
            ? value
            : value
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter(Boolean)
      })
    } catch {
      setInvalid((prev) => ({ ...prev, [field]: true }))
      return
    }
    setInvalid((prev) => ({ ...prev, [field]: false }))
    onChange({ ...defaults, creation: parsed })
  }
  const baseLabel = t('settings.creation.base')
  const locationLabel = t('settings.creation.location')
  const baseOptions = [
    { value: 'remote', label: t('settings.creation.remote') },
    { value: 'local', label: t('settings.creation.local') }
  ]
  return (
    <section className="workspace-creation">
      <h3 className="settings-group-title">{t('settings.creation.options')}</h3>
      <div className="settings-group-surface">
        <div className="workspace-creation-row">
          <span>{locationLabel}</span>
          <ChoiceSelect
            label={locationLabel}
            value={creation.location}
            options={[
              { value: 'nearby', label: t('settings.creation.near') },
              { value: 'home', label: t('settings.creation.home') }
            ]}
            onChange={(v) =>
              onChange({
                ...defaults,
                creation: { ...creation, location: v === 'home' ? 'home' : 'nearby' }
              })
            }
          />
        </div>
        <div className="workspace-creation-row">
          <span>{baseLabel}</span>
          <ChoiceSelect
            label={baseLabel}
            value={creation.base}
            options={baseOptions}
            onChange={(v) =>
              onChange({
                ...defaults,
                creation: { ...creation, base: v === 'local' ? 'local' : 'remote' }
              })
            }
          />
        </div>
        <label className="workspace-creation-row">
          {t('settings.creation.prefix')}
          <input
            value={draft.prefix}
            maxLength={128}
            aria-invalid={invalid.prefix}
            aria-describedby={invalid.prefix ? id + '-prefix' : undefined}
            onChange={(e) => edit('prefix', e.target.value)}
          />
        </label>
        {invalid.prefix && (
          <p id={id + '-prefix'} role="alert">
            {t('settings.creation.invalidPrefix')}
          </p>
        )}
        <label className="workspace-creation-row">
          {t('settings.creation.files')}
          <textarea
            rows={2}
            value={draft.files}
            aria-invalid={invalid.files}
            aria-describedby={invalid.files ? id + '-files' : id + '-hint'}
            onChange={(e) => edit('files', e.target.value)}
          />
        </label>
        <small id={id + '-hint'}>{t('settings.creation.hint')}</small>
        {invalid.files && (
          <p id={id + '-files'} role="alert">
            {t('settings.creation.invalid')}
          </p>
        )}
      </div>
    </section>
  )
}
