import { ApplicationSettingsSwitch } from '../../../shared/components/ApplicationSettingsSwitch'
import type { ReactNode } from 'react'
import { ChoiceSelect } from '../../../shared/components/ChoiceSelect'

import './preferences.css'
export function PreferenceRow({
  title,
  description,
  children
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <div className="pref-row">
      <div>
        <strong>{title}</strong>
        {description && <p>{description}</p>}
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
  return (
    <PreferenceRow title={title} description={description}>
      <ApplicationSettingsSwitch label={title} checked={checked} onClick={() => change(!checked)} />
    </PreferenceRow>
  )
}
