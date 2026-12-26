import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise'
import { useRef, useState, useLayoutEffect } from 'react'
import { useI18n } from '../../../i18n/useI18n'
import { ApplicationSettingsSwitch } from '../../../shared/components/ApplicationSettingsSwitch'
import { PreferenceGroup, PreferenceRow, PreferenceToggle } from './PreferenceRow'
import {
  formatShortcutBinding,
  normalizeShortcutBinding,
  type ApplicationShortcutBinding,
  type ShortcutPlatform
} from '../shortcuts/applicationShortcuts'

export function ShortcutFilters({
  resetAll,
  query,
  setQuery,
  changedOnly,
  setChangedOnly,
  platform,
  stopRecording
}: {
  resetAll: () => void
  query: ApplicationShortcutBinding | null
  setQuery: (value: ApplicationShortcutBinding | null) => void
  changedOnly: boolean
  setChangedOnly: (value: boolean) => void
  platform: ShortcutPlatform
  stopRecording: () => void
}) {
  const { t } = useI18n()
  const [finding, setFinding] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    if (finding) input.current?.focus()
  }, [finding])
  const close = () => {
    setFinding(false)
    setQuery(null)
    trigger.current?.focus()
  }
  return (
    <PreferenceGroup
      title={t('settings.shortcuts.manage')}
      action={
        <button className="shortcut-settings-reset-all" type="button" onClick={resetAll}>
          <ArrowCounterClockwiseIcon size={14} weight="bold" aria-hidden="true" />
          {t('settings.shortcuts.resetAll')}
        </button>
      }
    >
      <PreferenceToggle
        title={t('settings.changed')}
        description={t('settings.shortcuts.changedHint')}
        checked={changedOnly}
        change={(value) => {
          stopRecording()
          setChangedOnly(value)
        }}
      />
      <PreferenceRow title={t('settings.findKey')} description={t('settings.shortcuts.findHint')}>
        <ApplicationSettingsSwitch
          label={t('settings.findKey')}
          checked={finding}
          onClick={(event) => {
            trigger.current = event.currentTarget
            stopRecording()
            if (finding) close()
            else setFinding(true)
          }}
        />
      </PreferenceRow>
      {finding && (
        <div className="prefs-tools">
          <input
            ref={input}
            aria-label={t('settings.findKey')}
            placeholder={t('settings.shortcuts.pressHint')}
            readOnly
            value={query ? formatShortcutBinding(query, platform).join(' ') : ''}
            onFocus={stopRecording}
            onKeyDown={(event) => {
              if (event.key === 'Tab' || event.nativeEvent.isComposing) return
              event.preventDefault()
              event.stopPropagation()
              if (event.key === 'Escape') return close()
              if (['Delete', 'Backspace'].includes(event.key)) return setQuery(null)
              const binding = normalizeShortcutBinding(event.nativeEvent, platform)
              if (binding) setQuery(binding)
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery(null)
                input.current?.focus()
              }}
            >
              {t('settings.clearFind')}
            </button>
          )}
        </div>
      )}
    </PreferenceGroup>
  )
}
