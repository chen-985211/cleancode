import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { MinusIcon } from '@phosphor-icons/react/dist/csr/Minus'
import { ElasticSegmentedControl } from '../../../shared/components/ElasticSegmentedControl'
import { useI18n } from '../../../i18n/useI18n'
import { ApplicationSettingsSwitch } from '../../../shared/components/ApplicationSettingsSwitch'
import { useId, useState, type ReactNode } from 'react'
import { ChoiceSelect } from '../../../shared/components/ChoiceSelect'

import './preferences.css'
export function PreferenceRow({
  title,
  titleId,
  descriptionId,
  description,
  children
}: {
  title: string
  titleId?: string
  descriptionId?: string
  description?: string
  children: ReactNode
}) {
  return (
    <div className="pref-row">
      <div>
        <strong id={titleId}>{title}</strong>
        {description && <p id={descriptionId}>{description}</p>}
      </div>
      {children}
    </div>
  )
}
export function PreferenceSelect<V extends string>({
  title,
  value,
  choices,
  change,
  description
}: {
  title: string
  value: V
  choices: readonly (readonly [V, string])[]
  change: (value: V) => void
  description?: string
}) {
  return (
    <PreferenceRow title={title} description={description}>
      <ChoiceSelect
        label={title}
        value={value}
        options={choices.map(([id, label]) => ({ value: id, label }))}
        onChange={(id) => {
          const option = choices.find((c) => c[0] === id)
          if (option) change(option[0])
        }}
      />
    </PreferenceRow>
  )
}

export function PreferenceToggle({
  title,
  checked,
  change,
  description
}: {
  title: string
  checked: boolean
  change: (value: boolean) => void
  description?: string
}) {
  const id = useId()
  const descriptionId = description ? id : undefined
  return (
    <PreferenceRow title={title} description={description} descriptionId={descriptionId}>
      <ApplicationSettingsSwitch
        label={title}
        aria-describedby={descriptionId}
        checked={checked}
        onClick={() => change(!checked)}
      />
    </PreferenceRow>
  )
}

export function PreferenceGroup({
  title,
  action,
  children,
  disabled,
  className = ''
}: {
  title: string
  action?: ReactNode
  children: ReactNode
  disabled?: boolean
  className?: string
}) {
  const id = useId()
  const caption = (
    <h3 id={id} className="settings-group-title">
      {title}
    </h3>
  )
  return (
    <section aria-labelledby={id}>
      {action ? (
        <header className="settings-group-header">
          {caption}
          {action}
        </header>
      ) : (
        caption
      )}
      {disabled === undefined ? (
        <div className={`settings-group-surface ${className}`}>{children}</div>
      ) : (
        <fieldset
          className="settings-group-surface prefs-fields"
          disabled={disabled}
          aria-labelledby={id}
        >
          {children}
        </fieldset>
      )}
    </section>
  )
}

export function PreferenceSegments<V extends string>({
  title,
  description,
  choices,
  value,
  change
}: {
  title: string
  description?: string
  choices: readonly (readonly [V, string])[]
  value: V
  change: (value: V) => void
}) {
  const id = useId()
  return (
    <PreferenceRow title={title} titleId={id} description={description}>
      <ElasticSegmentedControl
        labelledBy={id}
        options={choices.map(([value, label]) => ({ value, label }))}
        value={value}
        onChange={change}
      />
    </PreferenceRow>
  )
}

export function FontSizeControl({
  title,
  min,
  max,
  value,
  change
}: {
  title: string
  min: number
  max: number
  value: number
  change: (size: number) => void
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState<string>()
  const step = (delta: number) => {
    setDraft(undefined)
    change(Math.min(max, Math.max(min, value + delta)))
  }
  return (
    <PreferenceRow title={title}>
      <div className="pref-size">
        <button
          type="button"
          aria-label={t('settings.decrease', { name: title })}
          disabled={value <= min}
          onClick={() => step(-1)}
        >
          <MinusIcon aria-hidden size={14} />
        </button>
        <input
          aria-label={title}
          type="number"
          min={min}
          max={max}
          value={draft ?? value}
          onChange={(event) => {
            const next = event.currentTarget.valueAsNumber
            setDraft(event.currentTarget.value)
            if (Number.isInteger(next) && next >= min && next <= max) change(next)
          }}
          onBlur={() => setDraft(undefined)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <span aria-hidden="true">{t('settings.unit.pixels')}</span>
        <button
          type="button"
          aria-label={t('settings.increase', { name: title })}
          disabled={value >= max}
          onClick={() => step(1)}
        >
          <PlusIcon aria-hidden size={14} />
        </button>
      </div>
    </PreferenceRow>
  )
}
