import { defaultAgentProviderPreferences } from '../../application/dto/AgentProviderPreferencesDefaults'
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise'
import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/csr/ArrowSquareOut'
import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowsClockwise'
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check'
import { CircleNotchIcon } from '@phosphor-icons/react/dist/csr/CircleNotch'
import { useCallback, useMemo, useState, type ReactNode } from 'react'

import type { AgentProviderDescriptor } from '../../application/ports/AgentProviderContribution'
import type { UpdateAgentProviderPreferencesCommand } from '../../application/use-cases/UpdateAgentProviderPreferencesUseCase'
import type {
  AgentProviderOverrideSnapshot,
  AgentProviderPreferencesSnapshot
} from '../../domain/aggregates/AgentProviderPreferences'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import {
  useSelectionFeedbackMotion,
  useSelectionIndicatorMotion
} from '../../../../presentation/shared/hooks/useSelectionMotion'
import { AgentProviderIcon } from './AgentProviderIcon'
import type { AgentMaintenanceItem } from '../../application/dto/AgentMaintenance'
import { useAgentMaintenance } from '../view-models/useAgentMaintenance'
import { AgentMaintenanceControls } from './AgentMaintenanceControls'
import { useAgentProviderCatalog } from '../view-models/useAgentProviderCatalog'

const defaultPreferences = defaultAgentProviderPreferences

export function AgentSettingsPane({
  defaultProviderId,
  preferences = defaultPreferences,
  preferencesStatus = 'ready',
  onRefresh,
  onPreferencesChange
}: {
  readonly defaultProviderId: string | null
  readonly preferences?: AgentProviderPreferencesSnapshot
  readonly preferencesStatus?: 'loading' | 'ready' | 'unavailable'
  readonly onRefresh: () => Promise<void> | void
  readonly onPreferencesChange: (
    command: UpdateAgentProviderPreferencesCommand
  ) => Promise<void> | void
}) {
  const { t } = useI18n()
  const catalog = useAgentProviderCatalog()
  const { items, updates, send, failed, refreshing, checking } = useAgentMaintenance(
    catalog.status === 'ready'
  )
  const [manualCheck, setManualCheck] = useState(false)
  const isRefreshing = refreshing || (manualCheck && checking)
  const [pendingPreference, setPendingPreference] = useState<string | null>(null)
  const [permissionSelectionContainerRef, permissionSelectionIndicatorRef] =
    useSelectionIndicatorMotion(preferences.permissionMode)

  const updatePreferences = useCallback(
    async (key: string, command: UpdateAgentProviderPreferencesCommand): Promise<void> => {
      setPendingPreference(key)
      try {
        await onPreferencesChange(command)
      } finally {
        setPendingPreference(null)
      }
    },
    [onPreferencesChange]
  )

  const groups = useMemo(() => {
    const installed: AgentProviderDescriptor[] = []
    const missing: AgentProviderDescriptor[] = []
    const unconfirmed: AgentProviderDescriptor[] = []
    let checking = false
    if (catalog.status === 'ready') {
      for (const provider of catalog.providers) {
        switch (items.get(provider.id)?.status) {
          case 'installed':
          case 'upgrade_required':
            installed.push(provider)
            break
          case 'missing':
            missing.push(provider)
            break
          case 'timed_out':
          case 'temporarily_unavailable':
          case 'unavailable':
            unconfirmed.push(provider)
            break
          default:
            checking = true
        }
      }
    }
    return { installed, missing, unconfirmed, checking }
  }, [catalog, items])

  const renderProvider = (provider: AgentProviderDescriptor) => {
    const item = items.get(provider.id)!
    const controls = (
      <AgentMaintenanceControls item={item} name={provider.displayName} send={send} />
    )
    return item.status === 'installed' ? (
      <InstalledAgentSettingsRow
        defaultProviderId={defaultProviderId}
        key={provider.id}
        maintenance={controls}
        pendingPreference={pendingPreference}
        preferences={preferences}
        provider={provider}
        onPreferencesChange={updatePreferences}
      />
    ) : (
      <AgentInspectionRow
        item={item}
        maintenance={controls}
        key={provider.id}
        provider={provider}
      />
    )
  }

  const settingsDisabled = preferencesStatus !== 'ready' || pendingPreference !== null

  return (
    <div className="agent-settings-pane">
      <h3 id="agent-defaults-heading" className="settings-group-title">
        {t('settings.agents.preferences')}
      </h3>
      <section
        className="agent-settings-preferences settings-group-surface"
        aria-labelledby="agent-defaults-heading"
      >
        <div className="agent-settings-preference-row" data-setting="settings.agents.permission">
          <span>
            <strong id="agent-permissions-label">{t('settings.agents.permission')}</strong>
          </span>
          <div
            ref={permissionSelectionContainerRef}
            className="segmented-control agent-settings-segmented"
            aria-labelledby="agent-permissions-label"
            role="group"
          >
            <span
              ref={permissionSelectionIndicatorRef}
              className="selection-motion-indicator agent-settings-segmented__selection"
              data-selection-motion-target={preferences.permissionMode}
              aria-hidden="true"
            />
            {(['yolo', 'manual'] as const).map((mode) => (
              <button
                aria-pressed={preferences.permissionMode === mode}
                data-selection-motion-option={mode}
                disabled={settingsDisabled}
                key={mode}
                type="button"
                onClick={() => void updatePreferences('permissionMode', { permissionMode: mode })}
              >
                {t(`settings.agents.permission.${mode}`)}
              </button>
            ))}
          </div>
        </div>
      </section>

      {catalog.status === 'loading' ? (
        <div className="agent-settings-state" role="status" aria-busy="true">
          <CircleNotchIcon
            className="agent-settings-spinner"
            size={18}
            weight="bold"
            aria-hidden="true"
          />
          {t('settings.agents.loading')}
        </div>
      ) : catalog.status === 'unavailable' ? (
        <div className="agent-settings-state" role="status">
          {t('settings.agents.unavailable')}
        </div>
      ) : (
        <div className="agent-settings-catalog">
          {failed ? (
            <div role="alert" className="agent-settings-state">
              {t('settings.agents.runtimeUnavailable')}
            </div>
          ) : null}
          {groups.unconfirmed.length > 0 ? (
            <div className="agent-settings-list" role="status">
              {groups.unconfirmed.map(renderProvider)}
            </div>
          ) : null}
          <AgentSettingsSectionHeader
            count={groups.installed.length}
            titleKey="settings.agents.installed"
          >
            {groups.checking && !failed && !isRefreshing ? (
              <span className="agent-settings-row__status" role="status">
                <CircleNotchIcon className="agent-settings-spinner" size={12} aria-hidden="true" />
                {t('settings.agents.checking')}
              </span>
            ) : null}
            {updates.length > 1 && !checking ? (
              <button
                type="button"
                className="agent-settings-maintain settings-action"
                onClick={() => void send({ type: 'update', providerIds: updates })}
              >
                {t('settings.agents.updateAll')}
              </button>
            ) : null}
            <button
              className="agent-settings-refresh settings-action"
              disabled={isRefreshing}
              type="button"
              onClick={async () => {
                setManualCheck(true)
                await Promise.all([send({ type: 'refresh' }), onRefresh()])
              }}
            >
              <ArrowsClockwiseIcon
                className={isRefreshing ? 'agent-settings-spinner' : undefined}
                size={13}
                weight="bold"
                aria-hidden="true"
              />
              {t('settings.agents.refresh')}
            </button>
          </AgentSettingsSectionHeader>
          {groups.installed.length > 0 ? (
            <div className="agent-settings-list">{groups.installed.map(renderProvider)}</div>
          ) : !groups.checking ? (
            <div className="agent-settings-list__empty">{t('settings.agents.noneInstalled')}</div>
          ) : null}
          <AgentSettingsSectionHeader
            count={groups.missing.length}
            titleKey="settings.agents.status.missing"
          />
          {groups.missing.length > 0 ? (
            <div className="agent-settings-list">{groups.missing.map(renderProvider)}</div>
          ) : !groups.checking && groups.unconfirmed.length === 0 && groups.installed.length > 0 ? (
            <div className="agent-settings-list__empty">{t('settings.agents.noneMissing')}</div>
          ) : null}
        </div>
      )}
    </div>
  )
}

function AgentSettingsSectionHeader({
  children,
  count,
  titleKey
}: {
  readonly children?: ReactNode
  readonly count: number
  readonly titleKey: 'settings.agents.installed' | 'settings.agents.status.missing'
}) {
  const { t } = useI18n()
  const title = t(titleKey)
  return (
    <header data-setting={titleKey} className="agent-settings-section-header">
      <h3>
        {title}
        <span className="agent-settings-count">{count}</span>
      </h3>
      {children}
    </header>
  )
}

function InstalledAgentSettingsRow({
  maintenance,
  defaultProviderId,
  pendingPreference,
  preferences,
  provider,
  onPreferencesChange
}: {
  readonly defaultProviderId: string | null
  readonly maintenance: ReactNode
  readonly pendingPreference: string | null
  readonly preferences: AgentProviderPreferencesSnapshot
  readonly provider: AgentProviderDescriptor
  readonly onPreferencesChange: (
    key: string,
    command: UpdateAgentProviderPreferencesCommand
  ) => Promise<void>
}) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const disabled = preferences.disabledProviderIds.includes(provider.id)
  const isDefault = defaultProviderId === provider.id
  const enabledSelectionMotionRef = useSelectionFeedbackMotion(!disabled)
  const defaultSelectionMotionRef = useSelectionFeedbackMotion(isDefault)
  const expandedSelectionMotionRef = useSelectionFeedbackMotion(expanded)

  return (
    <article
      ref={defaultSelectionMotionRef}
      className="agent-settings-row"
      data-default={isDefault || undefined}
      data-disabled={disabled || undefined}
    >
      <div className="agent-settings-row__main">
        <span className="agent-settings-row__icon" aria-hidden="true">
          <AgentProviderIcon icon={provider.icon} />
        </span>
        <span className="agent-settings-row__identity">
          <strong>{provider.displayName}</strong>
        </span>
        <span className="agent-settings-row__actions">
          {maintenance}
          <button
            ref={enabledSelectionMotionRef}
            aria-checked={!disabled}
            aria-label={t('settings.agents.enableAgent', { agent: provider.displayName })}
            className="agent-settings-enabled settings-action"
            disabled={pendingPreference !== null}
            role="switch"
            type="button"
            onClick={() =>
              void onPreferencesChange(`enabled:${provider.id}`, {
                disabledProviderIds: disabled
                  ? preferences.disabledProviderIds.filter((id) => id !== provider.id)
                  : [...preferences.disabledProviderIds, provider.id]
              })
            }
          >
            <span>{t(disabled ? 'settings.agents.disabled' : 'settings.agents.enabled')}</span>
          </button>
          <button
            aria-pressed={isDefault}
            className={
              isDefault ? 'agent-settings-default' : 'agent-settings-default settings-action'
            }
            disabled={disabled || isDefault || pendingPreference !== null}
            type="button"
            onClick={() =>
              void onPreferencesChange(`default:${provider.id}`, {
                defaultProviderId: provider.id
              })
            }
          >
            {isDefault ? <CheckIcon size={12} weight="bold" aria-hidden="true" /> : null}
            {t(isDefault ? 'settings.agents.default' : 'settings.agents.setDefault')}
          </button>
          {provider.launch ? (
            <button
              ref={expandedSelectionMotionRef}
              aria-expanded={expanded}
              aria-label={t('settings.agents.editLaunch', { agent: provider.displayName })}
              className="agent-settings-expand settings-action"
              type="button"
              onClick={() => setExpanded((value) => !value)}
            >
              <CaretDownIcon size={14} weight="bold" aria-hidden="true" />
            </button>
          ) : (
            <ProviderDocumentationLink provider={provider} />
          )}
        </span>
      </div>
      {expanded && provider.launch ? (
        <AgentLaunchConfigurationEditor
          pendingPreference={pendingPreference}
          preferences={preferences}
          provider={provider}
          onPreferencesChange={onPreferencesChange}
        />
      ) : null}
    </article>
  )
}

function AgentInspectionRow({
  item,
  maintenance,
  provider
}: {
  readonly item: AgentMaintenanceItem
  readonly maintenance: ReactNode
  readonly provider: AgentProviderDescriptor
}) {
  const { t } = useI18n()
  const { status } = item
  const showGuide =
    (status === 'missing' || status === 'upgrade_required') &&
    item.phase === 'idle' &&
    (!item.action || item.error)
  return (
    <article className="agent-settings-row agent-settings-row--available">
      <div className="agent-settings-row__main">
        <span className="agent-settings-row__icon" aria-hidden="true">
          <AgentProviderIcon icon={provider.icon} />
        </span>
        <span className="agent-settings-row__identity">
          <strong>{provider.displayName}</strong>
        </span>
        <span className="agent-settings-row__actions">
          {status !== 'missing' && status !== 'checking' ? (
            <span className="agent-settings-row__status">
              {status === 'unavailable'
                ? t('settings.agents.runtimeUnavailable')
                : t(`settings.agents.status.${status}`)}
            </span>
          ) : null}
          {maintenance}
          {showGuide ? <ProviderDocumentationLink provider={provider} showLabel /> : null}
        </span>
      </div>
    </article>
  )
}

function AgentLaunchConfigurationEditor({
  pendingPreference,
  preferences,
  provider,
  onPreferencesChange
}: {
  readonly pendingPreference: string | null
  readonly preferences: AgentProviderPreferencesSnapshot
  readonly provider: AgentProviderDescriptor
  readonly onPreferencesChange: (
    key: string,
    command: UpdateAgentProviderPreferencesCommand
  ) => Promise<void>
}) {
  const { t } = useI18n()
  const launch = provider.launch!
  const override = preferences.providerOverrides[provider.id]
  const [executable, setExecutable] = useState(override?.executable ?? launch.executable)
  const [argumentsText, setArgumentsText] = useState(override?.argumentsText ?? '')
  const [environmentText, setEnvironmentText] = useState(
    formatEnvironment(override?.environment ?? {})
  )
  const [error, setError] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    const environment = parseEnvironment(environmentText)
    if (!environment) {
      setError(t('settings.agents.environmentInvalid'))
      return
    }
    setError(null)
    const nextOverride: AgentProviderOverrideSnapshot = {
      argumentsText,
      environment,
      ...(executable.trim() && executable.trim() !== launch.executable
        ? { executable: executable.trim() }
        : {})
    }
    await onPreferencesChange(`override:${provider.id}`, {
      providerOverrides: {
        ...preferences.providerOverrides,
        [provider.id]: nextOverride
      }
    })
  }

  const reset = async (): Promise<void> => {
    const providerOverrides = { ...preferences.providerOverrides }
    delete providerOverrides[provider.id]
    setError(null)
    await onPreferencesChange(`override:${provider.id}`, { providerOverrides })
    setExecutable(launch.executable)
    setArgumentsText('')
    setEnvironmentText('')
  }

  return (
    <div className="agent-settings-launch-editor">
      <div className="agent-settings-launch-editor__summary">
        <code>{formatLaunchSummary(provider, preferences)}</code>
        <ProviderDocumentationLink provider={provider} />
      </div>
      <label>
        <span>{t('settings.agents.executable')}</span>
        <input
          spellCheck={false}
          value={executable}
          onChange={(event) => setExecutable(event.target.value)}
        />
      </label>
      <label>
        <span>{t('settings.agents.arguments')}</span>
        <input
          placeholder={launch.defaultArguments.join(' ')}
          spellCheck={false}
          value={argumentsText}
          onChange={(event) => setArgumentsText(event.target.value)}
        />
      </label>
      <label>
        <span>{t('settings.agents.environment')}</span>
        <textarea
          placeholder={formatEnvironment(launch.defaultEnvironment)}
          rows={Math.max(2, Math.min(5, environmentText.split('\n').length))}
          spellCheck={false}
          value={environmentText}
          onChange={(event) => setEnvironmentText(event.target.value)}
        />
      </label>
      <p>{t('settings.agents.launchHint')}</p>
      {error ? <div className="agent-settings-launch-editor__error">{error}</div> : null}
      <div className="agent-settings-launch-editor__actions">
        <button
          className="settings-action"
          disabled={pendingPreference !== null}
          type="button"
          onClick={() => void reset()}
        >
          <ArrowCounterClockwiseIcon size={12} weight="bold" aria-hidden="true" />
          {t('settings.agents.resetLaunch')}
        </button>
        <button
          className="agent-settings-launch-editor__save"
          disabled={pendingPreference !== null}
          type="button"
          onClick={() => void save()}
        >
          {t('settings.agents.saveLaunch')}
        </button>
      </div>
    </div>
  )
}

function ProviderDocumentationLink({
  provider,
  showLabel = false
}: {
  readonly provider: AgentProviderDescriptor
  readonly showLabel?: boolean
}) {
  const { t } = useI18n()
  if (!provider.documentationUrl) return null
  return (
    <a
      aria-label={t('settings.agents.openDocumentation', { agent: provider.displayName })}
      className="agent-settings-documentation settings-action"
      href={provider.documentationUrl}
      rel="noreferrer"
      target="_blank"
    >
      {showLabel ? t('settings.agents.installGuide') : null}
      <ArrowSquareOutIcon size={13} weight="bold" aria-hidden="true" />
    </a>
  )
}

function formatLaunchSummary(
  provider: AgentProviderDescriptor,
  preferences: AgentProviderPreferencesSnapshot
): string {
  const launch = provider.launch
  if (!launch) return provider.id
  const override = preferences.providerOverrides[provider.id]
  const permissionArguments =
    preferences.permissionMode === 'yolo' ? (launch.permission?.arguments ?? []) : []
  return [
    override?.executable ?? launch.executable,
    ...launch.defaultArguments,
    ...permissionArguments,
    override?.argumentsText ?? ''
  ]
    .filter(Boolean)
    .join(' ')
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
