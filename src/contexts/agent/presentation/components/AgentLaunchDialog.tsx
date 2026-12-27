import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise'
import { useId, useLayoutEffect, useRef, useState } from 'react'

import { useI18n } from '../../../../presentation/i18n/useI18n'
import { OverlaySurfaceMotion } from '../../../../presentation/shared/components/SurfaceMotion'
import type { AgentProviderDescriptor } from '../../application/ports/AgentProviderContribution'
import type { AgentProviderPreferencesSnapshot } from '../../domain/aggregates/AgentProviderPreferences'
import { AgentProviderIcon } from './AgentProviderIcon'

type Overrides = AgentProviderPreferencesSnapshot['providerOverrides']
const background = () =>
  Array.from(document.querySelectorAll<HTMLElement>('#application-settings-dialog'))

export function AgentLaunchDialog({
  provider,
  trigger,
  overrides,
  disabled,
  onSave,
  onExitComplete
}: {
  readonly provider: AgentProviderDescriptor
  readonly trigger: HTMLButtonElement
  readonly overrides: Overrides
  readonly disabled: boolean
  readonly onSave: (overrides: Overrides) => Promise<void> | void
  readonly onExitComplete: () => void
}) {
  const { t } = useI18n()
  const titleId = useId()
  const errorId = useId()
  const command = useRef<HTMLInputElement>(null)
  const environmentField = useRef<HTMLTextAreaElement>(null)
  const [open, setOpen] = useState(true)
  const [saving, setSaving] = useState(false)
  const launch = provider.launch!
  const override = overrides[provider.id]
  const [executable, setExecutable] = useState(override?.executable ?? launch.executable)
  const [argumentsText, setArgumentsText] = useState(override?.argumentsText ?? '')
  const [environmentText, setEnvironmentText] = useState(() =>
    formatEnvironment(override?.environment ?? {})
  )
  const [error, setError] = useState<'environmentInvalid' | 'saveFailed' | null>(null)

  useLayoutEffect(() => {
    if (open) command.current?.focus({ preventScroll: true })
    else trigger.focus({ preventScroll: true })
  }, [open, trigger])

  function reset() {
    setExecutable(launch.executable)
    setArgumentsText('')
    setEnvironmentText('')
    setError(null)
  }

  async function save() {
    if (disabled || saving) return
    const environment = parseEnvironment(environmentText)
    if (!environment) {
      setError('environmentInvalid')
      environmentField.current?.focus()
      return
    }
    const next = { ...overrides }
    const custom = executable.trim() && executable.trim() !== launch.executable
    if (custom || argumentsText.trim() || Object.keys(environment).length) {
      next[provider.id] = {
        argumentsText,
        environment,
        ...(custom ? { executable: executable.trim() } : {})
      }
    } else {
      delete next[provider.id]
    }
    setError(null)
    setSaving(true)
    try {
      await onSave(next)
      setOpen(false)
    } catch {
      setError('saveFailed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <OverlaySurfaceMotion
      open={open}
      onExitComplete={onExitComplete}
      className="agent-launch-overlay agent-settings-portal overlay-surface-motion overlay-surface-motion--dialog"
      role="dialog"
      aria-labelledby={titleId}
      aria-modal="true"
      isolationTargets={background}
      data-shortcut-capture=""
      onMouseDown={(event) => {
        if (!saving && event.target === event.currentTarget) setOpen(false)
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          if (!saving) setOpen(false)
        }
        if (event.key === 'Tab') {
          const targets = event.currentTarget.querySelectorAll<HTMLElement>(
            'input,textarea,button:enabled'
          )
          const first = targets[0]
          const last = targets[targets.length - 1]
          if (event.target === (event.shiftKey ? first : last)) {
            event.preventDefault()
            const next = event.shiftKey ? last : first
            next.focus()
          }
        }
      }}
    >
      <form
        className="agent-launch-dialog overlay-surface-motion__content"
        aria-busy={saving}
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <h3 id={titleId}>
          <AgentProviderIcon icon={provider.icon} />
          {t('settings.agents.launchTitle', { agent: provider.displayName })}
        </h3>
        <label>
          {t('settings.agents.executable')}
          <input
            ref={command}
            spellCheck={false}
            readOnly={disabled || saving}
            placeholder={launch.executable}
            value={executable}
            onChange={(event) => setExecutable(event.target.value)}
          />
        </label>
        <label>
          {t('settings.agents.arguments')}
          <input
            placeholder={launch.defaultArguments.join(' ')}
            spellCheck={false}
            readOnly={disabled || saving}
            value={argumentsText}
            onChange={(event) => setArgumentsText(event.target.value)}
          />
        </label>
        <label>
          {t('settings.agents.environment')}
          <textarea
            ref={environmentField}
            aria-invalid={error === 'environmentInvalid'}
            aria-describedby={error === 'environmentInvalid' ? errorId : undefined}
            placeholder={formatEnvironment(launch.defaultEnvironment) || 'NAME=value'}
            rows={3}
            spellCheck={false}
            readOnly={disabled || saving}
            value={environmentText}
            onChange={(event) => {
              setEnvironmentText(event.target.value)
              setError(null)
            }}
          />
        </label>
        {error ? (
          <p className="agent-settings-error" id={errorId} role="alert">
            {t(`settings.agents.${error}`)}
          </p>
        ) : (
          <p>{t('settings.agents.launchHint')}</p>
        )}
        <footer>
          <button type="button" disabled={disabled || saving} onClick={reset}>
            <ArrowCounterClockwiseIcon size={14} aria-hidden="true" />
            {t('settings.agents.resetLaunch')}
          </button>
          <button type="button" disabled={saving} onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </button>
          <button type="submit" disabled={disabled} aria-disabled={disabled || saving}>
            {t('settings.agents.saveLaunch')}
          </button>
        </footer>
      </form>
    </OverlaySurfaceMotion>
  )
}

function formatEnvironment(environment: Readonly<Record<string, string>>): string {
  return Object.entries(environment)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n')
}

function parseEnvironment(value: string): Record<string, string> | null {
  const environment: Record<string, string> = {}
  for (const rawLine of value.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const separator = line.indexOf('=')
    const name = separator < 0 ? '' : line.slice(0, separator).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return null
    environment[name] = line.slice(separator + 1)
  }
  return environment
}
