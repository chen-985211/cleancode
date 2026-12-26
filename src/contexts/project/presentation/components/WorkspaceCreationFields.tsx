import { useState } from 'react'
import {
  normalizeWorkspaceCreation,
  type WorkspaceDefaults
} from '../../application/dto/WorkspaceInitializationDetails'
import { ChoiceSelect } from '../../../../presentation/shared/components/ChoiceSelect'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import type { WorkspaceDefaultsCatalog } from './WorkspaceDefaultsContents'

type Creation = NonNullable<WorkspaceDefaults['creation']>
export function WorkspaceCreationFields({
  projectDirectory,
  defaults,
  providers,
  templates,
  onChange
}: WorkspaceDefaultsCatalog & {
  projectDirectory?: string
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
  const [invalid, setInvalid] = useState(false)
  function edit(next: typeof draft) {
    setDraft(next)
    let parsed: Creation
    try {
      parsed = normalizeWorkspaceCreation({
        ...creation,
        prefix: next.prefix,
        files: next.files
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
      })
    } catch {
      setInvalid(true)
      return
    }
    setInvalid(false)
    onChange({ ...defaults, creation: parsed })
  }
  const names = [
    ...defaults.agents.map(
      (a) => (providers.find((p) => p.id === a.providerId)?.name ?? a.providerId) + ' × ' + a.count
    ),
    ...defaults.templates.map(
      (item) => templates.find((x) => x.id === item.templateId)?.name ?? item.templateId
    )
  ]
  const label = t('settings.creation.preview')
  const baseLabel = t('settings.creation.base')
  const locationLabel = t('settings.creation.location')
  const baseOptions = [
    { value: 'remote', label: t('settings.creation.remote') },
    { value: 'local', label: t('settings.creation.local') }
  ]
  return (
    <section className="workspace-creation">
      <div className="workspace-preview" aria-label={label} role="region">
        <strong>{label}</strong>
        <code>
          {creation.location === 'home' ? '~/.cleancode/worktrees/' : '../worktrees/'}
          {projectDirectory?.split(/[\\/]/).filter(Boolean).at(-1) ??
            t('settings.creation.project')}
          /{creation.prefix}
          {t('settings.creation.example')}
        </code>
        <span>
          {baseOptions.find((b) => b.value === creation.base)?.label} ·{' '}
          {names.join(' · ') || t('settings.creation.blank')} ·{' '}
          {t('settings.creation.count', { count: creation.files.length })}
        </span>
      </div>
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
          onChange={(e) => edit({ ...draft, prefix: e.target.value })}
        />
      </label>
      <label className="workspace-creation-row">
        {t('settings.creation.files')}
        <textarea
          rows={2}
          value={draft.files}
          onChange={(e) => edit({ ...draft, files: e.target.value })}
        />
      </label>
      <small>{t('settings.creation.hint')}</small>
      {invalid && <p role="alert">{t('settings.creation.invalid')}</p>}
    </section>
  )
}
