import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise'
import { EraserIcon } from '@phosphor-icons/react/dist/csr/Eraser'
import {
  memo,
  useImperativeHandle,
  useMemo,
  useState,
  type Ref,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import { useI18n } from '../../../i18n/useI18n'
import { TooltipLabel } from '../../../shared/components/Tooltip'
import { useSelectionFeedbackMotion } from '../../../shared/hooks/useSelectionMotion'
import { applicationShortcutCommandMessageKeys } from '../shortcuts/applicationShortcutTooltips'
import {
  applicationShortcutBindingsEqual,
  applicationShortcutGroups,
  getDefaultApplicationShortcutBindings,
  findShortcutConflict,
  formatShortcutBinding,
  normalizeShortcutBinding,
  type ApplicationShortcutBinding,
  type ApplicationShortcutBindings,
  type ApplicationShortcutCommand,
  type ShortcutPlatform
} from '../shortcuts/applicationShortcuts'
import { matchNormalizedSearch } from './settingsSearchIndex'
import { ShortcutFilters, type ShortcutFilter } from './ShortcutFilters'

const initialFilter: ShortcutFilter = { group: 'all', changedOnly: false, query: '' }

export interface ShortcutSettingsHandle {
  stopRecording(): void
  reset(): void
}

interface ShortcutSettingsProps {
  readonly ref: Ref<ShortcutSettingsHandle>
  readonly platform: ShortcutPlatform
  readonly bindings: ApplicationShortcutBindings
  readonly onBindingChange: (
    command: ApplicationShortcutCommand,
    binding: ApplicationShortcutBinding | null
  ) => void
  readonly onResetAll: () => void
}

export const ShortcutSettingsPane = memo(function ShortcutSettingsPane({
  ref,
  platform,
  bindings,
  onBindingChange,
  onResetAll
}: ShortcutSettingsProps) {
  const { t } = useI18n()
  const [filter, setFilter] = useState(initialFilter)
  const [recording, setRecording] = useState<{
    command: ApplicationShortcutCommand
    error?: string
  } | null>(null)
  // Cancelling a global search preserves local filters. Choosing a result must reveal it.
  useImperativeHandle(
    ref,
    () => ({
      stopRecording: () => setRecording(null),
      reset() {
        setRecording(null)
        setFilter(initialFilter)
      }
    }),
    []
  )

  const defaults = useMemo(() => getDefaultApplicationShortcutBindings(platform), [platform])
  const catalog = useMemo(
    () =>
      applicationShortcutGroups.map(({ id, commands }) => ({
        id,
        label: t(`settings.shortcuts.group.${id}`),
        commands: commands.map((command) => {
          const key = applicationShortcutCommandMessageKeys[command]
          const action = t(key)
          const binding = bindings[command]
          return {
            command,
            key,
            action,
            binding,
            name: action.toLowerCase(),
            keys: formatShortcutBinding(binding, platform),
            changed: !applicationShortcutBindingsEqual(binding, defaults[command]),
            edit: t('settings.shortcuts.edit', { action }),
            clear: t('settings.shortcuts.clear', { action }),
            reset: t('settings.shortcuts.reset', { action })
          }
        })
      })),
    [bindings, defaults, platform, t]
  )

  const groups = useMemo(() => {
    const { group, query, changedOnly } = filter
    const matches = typeof query === 'string' && query ? matchNormalizedSearch(query) : null
    return catalog
      .filter((section) => group === 'all' || group === section.id)
      .map((section) => ({
        ...section,
        commands: section.commands.filter((row) => {
          if (changedOnly && !row.changed) return false
          if (matches) return matches(row.name)
          return (
            !query ||
            typeof query === 'string' ||
            applicationShortcutBindingsEqual(query, row.binding)
          )
        })
      }))
      .filter((section) => section.commands.length)
  }, [catalog, filter])

  function change(command: ApplicationShortcutCommand, binding: ApplicationShortcutBinding | null) {
    onBindingChange(command, binding)
    setRecording(null)
  }

  function captureShortcut(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    command: ApplicationShortcutCommand
  ) {
    if (recording?.command !== command) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') return setRecording(null)
    if (event.key === 'Delete' || event.key === 'Backspace') return change(command, null)

    const binding = normalizeShortcutBinding(event.nativeEvent, platform)
    if (!binding) return setRecording({ command, error: t('settings.shortcuts.invalid') })
    const conflict = findShortcutConflict(bindings, command, binding)
    if (conflict) {
      setRecording({
        command,
        error: t('settings.shortcuts.conflict', {
          action: t(applicationShortcutCommandMessageKeys[conflict])
        })
      })
      return
    }
    change(command, binding)
  }

  return (
    <div className="shortcut-settings-pane">
      <ShortcutFilters
        resetAll={() => {
          setRecording(null)
          onResetAll()
        }}
        filter={filter}
        change={setFilter}
        platform={platform}
        stopRecording={() => setRecording(null)}
      />
      {!groups.length && <p role="status">{t('settings.noKeys')}</p>}
      <div className="shortcut-settings-list">
        {groups.map((group) => (
          <section
            className="shortcut-settings-group"
            role="group"
            aria-label={group.label}
            key={group.id}
          >
            <h3 className="shortcut-settings-group__title">{group.label}</h3>
            <div className="settings-group-surface">
              {group.commands.map((row) => {
                const { command, binding } = row
                const isRecording = recording?.command === command
                const error = isRecording ? recording.error : undefined
                const errorId = `application-shortcut-${command}-error`
                return (
                  <div className="shortcut-settings-row" data-setting={row.key} key={command}>
                    <div className="shortcut-settings-row__label">{row.action}</div>
                    <div className="shortcut-settings-row__controls">
                      <ShortcutRecorder
                        describedBy={error ? errorId : undefined}
                        label={row.edit}
                        selected={isRecording}
                        onClick={() => setRecording({ command })}
                        onKeyDown={(event) => captureShortcut(event, command)}
                      >
                        {isRecording ? (
                          <span className="shortcut-recorder__prompt">
                            {t('settings.shortcuts.recording')}
                          </span>
                        ) : binding === null ? (
                          <span className="shortcut-recorder__empty">
                            {t('settings.shortcuts.unassigned')}
                          </span>
                        ) : (
                          row.keys.map((label) => <kbd key={label}>{label}</kbd>)
                        )}
                      </ShortcutRecorder>
                      <TooltipLabel content={row.clear}>
                        <button
                          className="shortcut-row-action"
                          type="button"
                          aria-label={row.clear}
                          disabled={binding === null}
                          onClick={() => change(command, null)}
                        >
                          <EraserIcon size={15} weight="bold" aria-hidden="true" />
                        </button>
                      </TooltipLabel>
                      <TooltipLabel content={row.reset}>
                        <button
                          className="shortcut-row-action"
                          type="button"
                          aria-label={row.reset}
                          disabled={!row.changed}
                          onClick={() => change(command, defaults[command])}
                        >
                          <ArrowCounterClockwiseIcon size={15} weight="bold" aria-hidden="true" />
                        </button>
                      </TooltipLabel>
                    </div>
                    {error ? (
                      <p id={errorId} className="shortcut-settings-row__error" role="alert">
                        {error}
                      </p>
                    ) : isRecording ? (
                      <p className="shortcut-settings-row__hint">
                        {t('settings.shortcuts.captureHint')}
                      </p>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
})

function ShortcutRecorder({
  children,
  describedBy,
  label,
  onClick,
  onKeyDown,
  selected
}: {
  readonly children: ReactNode
  readonly describedBy?: string
  readonly label: string
  readonly onClick: () => void
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void
  readonly selected: boolean
}) {
  const selectionMotionRef = useSelectionFeedbackMotion(selected)

  return (
    <button
      ref={selectionMotionRef}
      className="shortcut-recorder"
      type="button"
      aria-describedby={describedBy}
      aria-label={label}
      aria-pressed={selected}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {children}
    </button>
  )
}
