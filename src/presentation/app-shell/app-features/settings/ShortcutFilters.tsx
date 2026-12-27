import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise'
import { FunnelSimpleIcon } from '@phosphor-icons/react/dist/csr/FunnelSimple'
import { KeyboardIcon } from '@phosphor-icons/react/dist/csr/Keyboard'
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import { XCircleIcon } from '@phosphor-icons/react/dist/csr/XCircle'
import { useRef } from 'react'
import { useI18n } from '../../../i18n/useI18n'
import { TooltipLabel } from '../../../shared/components/Tooltip'
import {
  applicationShortcutGroups,
  formatShortcutBinding,
  normalizeShortcutBinding,
  type ApplicationShortcutBinding,
  type ShortcutPlatform
} from '../shortcuts/applicationShortcuts'

export interface ShortcutFilter {
  readonly group: 'all' | (typeof applicationShortcutGroups)[number]['id']
  readonly changedOnly: boolean
  readonly query: string | ApplicationShortcutBinding | null
}

export function ShortcutFilters({
  resetAll,
  filter,
  change,
  platform,
  stopRecording
}: {
  resetAll: () => void
  filter: ShortcutFilter
  change: (filter: ShortcutFilter) => void
  platform: ShortcutPlatform
  stopRecording: () => void
}) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const { query, group, changedOnly } = filter
  const byKey = typeof query !== 'string'
  const value = byKey ? formatShortcutBinding(query, platform).join(' ') : query
  const label = t(byKey ? 'settings.findKey' : 'settings.shortcuts.search')
  function update(patch: Partial<ShortcutFilter>) {
    stopRecording()
    change({ ...filter, ...patch })
  }
  return (
    <div className="shortcut-filters">
      <div
        className="settings-search-field shortcut-search-field"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || (!byKey && !query)) return
          event.preventDefault()
          event.stopPropagation()
          update({ query: '' })
          if (byKey) toggle.current?.focus()
          else input.current?.focus()
        }}
      >
        <MagnifyingGlassIcon size={16} aria-hidden="true" />
        <input
          type="search"
          ref={input}
          aria-label={label}
          autoComplete="off"
          placeholder={byKey ? t('settings.shortcuts.pressHint') : label}
          readOnly={byKey}
          value={value}
          onFocus={stopRecording}
          onChange={(event) => {
            if (!byKey) update({ query: event.target.value })
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) {
              event.stopPropagation()
              return
            }
            if (!byKey || event.key === 'Tab' || event.key === 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Backspace' || event.key === 'Delete') return update({ query: null })
            const binding = normalizeShortcutBinding(event.nativeEvent, platform)
            if (binding) update({ query: binding })
          }}
        />
        {value && (
          <button
            type="button"
            aria-label={t('settings.clearFind')}
            onClick={() => {
              update({ query: byKey ? null : '' })
              input.current?.focus()
            }}
          >
            <XCircleIcon size={16} weight="fill" aria-hidden="true" />
          </button>
        )}
        <TooltipLabel content={t('settings.findKey')}>
          <button
            ref={toggle}
            type="button"
            aria-label={t('settings.findKey')}
            aria-pressed={byKey}
            onClick={() => {
              update({ query: byKey ? '' : null })
              input.current?.focus()
            }}
          >
            <KeyboardIcon size={17} aria-hidden="true" />
          </button>
        </TooltipLabel>
      </div>
      <div className="shortcut-filter-bar">
        <div
          className="shortcut-filter-options"
          role="group"
          aria-label={t('settings.shortcuts.categories')}
        >
          <button
            type="button"
            aria-pressed={group === 'all'}
            onClick={() => update({ group: 'all' })}
          >
            {t('settings.shortcuts.all')}
          </button>
          {applicationShortcutGroups.map(({ id }) => (
            <button
              type="button"
              key={id}
              aria-pressed={group === id}
              onClick={() => update({ group: id })}
            >
              {t(`settings.shortcuts.group.${id}`)}
            </button>
          ))}
          <button
            className="shortcut-filter-modified"
            type="button"
            aria-pressed={changedOnly}
            onClick={() => update({ changedOnly: !changedOnly })}
          >
            <FunnelSimpleIcon size={14} aria-hidden="true" />
            {t('settings.changed')}
          </button>
        </div>
        <button
          className="shortcut-settings-reset-all settings-action"
          type="button"
          onClick={resetAll}
        >
          <ArrowCounterClockwiseIcon size={14} weight="bold" aria-hidden="true" />
          {t('settings.shortcuts.resetAll')}
        </button>
      </div>
    </div>
  )
}
