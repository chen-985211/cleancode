import type { MessageKey } from '../../../i18n/messages'
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise'
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { MinusIcon } from '@phosphor-icons/react/dist/csr/Minus'
import { ElasticSegmentedControl } from '../../../shared/components/ElasticSegmentedControl'
import { useI18n } from '../../../i18n/useI18n'
import { ApplicationSettingsSwitch } from '../../../shared/components/ApplicationSettingsSwitch'
import { useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { TooltipLabel } from '../../../shared/components/Tooltip'
import { ChoiceSelect } from '../../../shared/components/ChoiceSelect'

import './preferences.css'
export function PreferenceRow({
  titleKey,
  titleId,
  descriptionId,
  description,
  children
}: {
  titleKey: MessageKey
  titleId?: string
  descriptionId?: string
  description?: string
  children: ReactNode
}) {
  const { t } = useI18n()
  return (
    <div className="pref-row" data-setting={titleKey}>
      <div>
        <strong id={titleId}>{t(titleKey)}</strong>
        {description && <p id={descriptionId}>{description}</p>}
      </div>
      {children}
    </div>
  )
}
export function PreferenceSelect<V extends string>({
  titleKey,
  value,
  choices,
  menuAlign,
  change,
  description
}: {
  titleKey: MessageKey
  value: V
  choices: readonly (readonly [V, string])[]
  menuAlign?: 'start' | 'end'
  change: (value: V) => void
  description?: string
}) {
  const { t } = useI18n()
  return (
    <PreferenceRow titleKey={titleKey} description={description}>
      <ChoiceSelect
        label={t(titleKey)}
        align={menuAlign}
        menuClassName="pref-choice-menu"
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
  titleKey,
  checked,
  disabled,
  change,
  description
}: {
  titleKey: MessageKey
  checked: boolean
  disabled?: boolean
  change: (value: boolean) => void
  description?: string
}) {
  const { t } = useI18n()
  const id = useId()
  const descriptionId = description ? id : undefined
  return (
    <PreferenceRow titleKey={titleKey} description={description} descriptionId={descriptionId}>
      <ApplicationSettingsSwitch
        label={t(titleKey)}
        aria-describedby={descriptionId}
        checked={checked}
        disabled={disabled}
        onClick={() => change(!checked)}
      />
    </PreferenceRow>
  )
}

export function PreferenceGroup({
  titleKey,
  action,
  children,
  className = ''
}: {
  titleKey: MessageKey
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  const { t } = useI18n()
  const id = useId()
  const caption = (
    <h3 id={id} className="settings-group-title">
      {t(titleKey)}
    </h3>
  )
  return (
    <section aria-labelledby={id} data-setting={titleKey}>
      {action ? (
        <header className="settings-group-header">
          {caption}
          {action}
        </header>
      ) : (
        caption
      )}
      <div className={`settings-group-surface ${className}`}>{children}</div>
    </section>
  )
}

export function PreferenceSegments<V extends string>({
  titleKey,
  description,
  choices,
  value,
  change
}: {
  titleKey: MessageKey
  description?: string
  choices: readonly (readonly [V, string])[]
  value: V
  change: (value: V) => void
}) {
  const id = useId()
  return (
    <PreferenceRow titleKey={titleKey} titleId={id} description={description}>
      <ElasticSegmentedControl
        labelledBy={id}
        options={choices.map(([value, label]) => ({ value, label }))}
        value={value}
        onChange={change}
      />
    </PreferenceRow>
  )
}

export function ResettableNumberRow({
  titleKey,
  value,
  defaultValue,
  unit,
  change,
  children
}: {
  titleKey: MessageKey
  value: number
  defaultValue: number
  unit?: string
  change: (value: number) => void
  children: (inputRef: Ref<HTMLInputElement>) => ReactNode
}) {
  const { t } = useI18n()
  const title = t(titleKey)
  const input = useRef<HTMLInputElement>(null)
  const resetLabel = t('settings.resetValue', {
    name: title,
    value: unit ? `${defaultValue} ${unit}` : String(defaultValue)
  })
  return (
    <PreferenceRow titleKey={titleKey}>
      <div className="pref-number">
        {value !== defaultValue && (
          <TooltipLabel content={resetLabel}>
            <button
              type="button"
              className="icon-button pref-reset"
              aria-label={resetLabel}
              onClick={() => {
                change(defaultValue)
                input.current?.focus({ preventScroll: true })
              }}
            >
              <ArrowCounterClockwiseIcon size={15} aria-hidden="true" />
            </button>
          </TooltipLabel>
        )}
        {children(input)}
      </div>
    </PreferenceRow>
  )
}

export function FontSizeControl({
  titleKey,
  min,
  max,
  value,
  defaultValue,
  change
}: {
  titleKey: MessageKey
  min: number
  max: number
  value: number
  defaultValue: number
  change: (size: number) => void
}) {
  const { t } = useI18n()
  const title = t(titleKey)
  const [draft, setDraft] = useState<string>()
  const unit = t('settings.unit.pixels')
  const commit = (size: number) => {
    setDraft(undefined)
    change(Math.min(max, Math.max(min, size)))
  }
  return (
    <ResettableNumberRow
      titleKey={titleKey}
      value={value}
      defaultValue={defaultValue}
      unit={unit}
      change={commit}
    >
      {(inputRef) => (
        <div className="pref-size">
          <button
            type="button"
            aria-label={t('settings.decrease', { name: title })}
            disabled={value <= min}
            onClick={() => commit(value - 1)}
          >
            <MinusIcon aria-hidden size={14} />
          </button>
          <input
            aria-label={t(titleKey)}
            ref={inputRef}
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
          <span aria-hidden="true">{unit}</span>
          <button
            type="button"
            aria-label={t('settings.increase', { name: title })}
            disabled={value >= max}
            onClick={() => commit(value + 1)}
          >
            <PlusIcon aria-hidden size={14} />
          </button>
        </div>
      )}
    </ResettableNumberRow>
  )
}
