import { AgentPreferencesRetry } from './AgentPreferencesRetry'
import { defaultAgentProviderPreferences } from '../../application/dto/AgentProviderPreferencesDefaults'
import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/csr/ArrowSquareOut'
import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowsClockwise'
import { useMemo, useState, type ReactNode } from 'react'

import type { AgentProviderDescriptor } from '../../application/ports/AgentProviderContribution'
import type { UpdateAgentProviderPreferencesCommand } from '../../application/use-cases/UpdateAgentProviderPreferencesUseCase'
import type { AgentProviderPreferencesSnapshot } from '../../domain/aggregates/AgentProviderPreferences'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { ChoiceSelect } from '../../../../presentation/shared/components/ChoiceSelect'
import { useSelectionIndicatorMotion } from '../../../../presentation/shared/hooks/useSelectionMotion'
import { AgentLaunchDialog } from './AgentLaunchDialog'
import { AgentSettingsMenu } from './AgentSettingsMenu'
import { AgentProviderIcon } from './AgentProviderIcon'
import type { AgentMaintenanceItem } from '../../application/dto/AgentMaintenance'
import type { CreatableAgentProviderSnapshot } from '../../application/dto/AgentProviderDiscoverySnapshot'
import { useAgentMaintenance } from '../view-models/useAgentMaintenance'
import { AgentMaintenanceControls } from './AgentMaintenanceControls'
import { useAgentProviderCatalog } from '../view-models/useAgentProviderCatalog'

const defaultPreferences = defaultAgentProviderPreferences

export function AgentSettingsPane({
  defaultProviderId,
  discoveredProviders,
  preferences = defaultPreferences,
  preferencesStatus = 'ready',
  onRetry,
  onRefresh,
  onPreferencesChange
}: {
  readonly defaultProviderId: string | null
  readonly discoveredProviders?: readonly CreatableAgentProviderSnapshot[]
  readonly preferences?: AgentProviderPreferencesSnapshot
  readonly onRetry?: () => Promise<void>
  readonly preferencesStatus?: 'loading' | 'ready' | 'unavailable'
  readonly onRefresh: () => Promise<void> | void
  readonly onPreferencesChange: (
    command: UpdateAgentProviderPreferencesCommand
  ) => Promise<void> | void
}) {
  const { t } = useI18n()
  const catalog = useAgentProviderCatalog()
  const {
    items,
    updates,
    send,
    failed,
    refreshing: isRefreshing,
    checking
  } = useAgentMaintenance(catalog.status === 'ready')
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [editor, setEditor] = useState<{
    provider: AgentProviderDescriptor
    trigger: HTMLButtonElement
    revision: number
  }>()
  const settingsDisabled = preferencesStatus !== 'ready' || saving
  const [permissionSelectionContainerRef, permissionSelectionIndicatorRef] =
    useSelectionIndicatorMotion(preferences.permissionMode)

  async function updatePreferences(command: UpdateAgentProviderPreferencesCommand): Promise<void> {
    if (settingsDisabled) return
    setSaving(true)
    setSaveFailed(false)
    try {
      await onPreferencesChange(command)
    } catch {
      setSaveFailed(true)
    } finally {
      setSaving(false)
    }
  }

  const groups = useMemo(() => {
    const installed: AgentProviderDescriptor[] = []
    const missing: AgentProviderDescriptor[] = []
    const unconfirmed: AgentProviderDescriptor[] = []
    // Discovery proves installation only for the providers it returned. Maintenance
    // takes precedence per provider, even when the new result is a failed probe.
    const discovered = new Map(
      discoveredProviders?.map(({ descriptor }) => [descriptor.id, descriptor])
    )
    const providers = catalog.status === 'ready' ? catalog.providers : discovered.values()
    let checking = catalog.status !== 'ready'
    for (const provider of providers) {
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
        case 'checking':
        case undefined:
          if (discovered.has(provider.id)) installed.push(provider)
          checking = true
      }
    }
    return { installed, missing, unconfirmed, checking }
  }, [catalog, discoveredProviders, items])

  const hasStartupResults = Boolean(discoveredProviders?.length)
  const checkError =
    catalog.status === 'unavailable'
      ? t('settings.agents.unavailable')
      : failed
        ? t('settings.agents.runtimeUnavailable')
        : null

  const defaultOptions = groups.installed
    .filter(
      ({ id }) =>
        items.get(id)?.status !== 'upgrade_required' &&
        !preferences.disabledProviderIds.includes(id)
    )
    .map(({ id, displayName, icon }) => ({
      value: id,
      label: displayName,
      icon: <AgentProviderIcon icon={icon} />,
      disabled: saving
    }))
  const selectedId =
    preferencesStatus === 'ready' ? defaultProviderId : preferences.defaultProviderId
  const selected = defaultOptions.find(({ value }) => value === selectedId)

  function defaultPlaceholder() {
    if (preferencesStatus === 'unavailable' || catalog.status === 'unavailable' || failed) {
      return t('settings.agents.runtimeUnavailable')
    }
    if (
      preferencesStatus === 'loading' ||
      catalog.status === 'loading' ||
      groups.checking ||
      isRefreshing
    ) {
      return t('settings.agents.loading')
    }
    return t(
      defaultOptions.length ? 'settings.agents.chooseDefault' : 'settings.agents.noneAvailable'
    )
  }

  const renderProvider = (provider: AgentProviderDescriptor) => {
    const item = items.get(provider.id)
    const controls =
      item && item.status !== 'checking' ? (
        <AgentMaintenanceControls item={item} name={provider.displayName} send={send} />
      ) : null
    const disabled = preferences.disabledProviderIds.includes(provider.id)
    return !item || item.status === 'checking' || item.status === 'installed' ? (
      <InstalledAgentSettingsRow
        isDefault={selected?.value === provider.id}
        key={provider.id}
        maintenance={controls}
        disabled={disabled}
        provider={provider}
      >
        <AgentSettingsMenu
          provider={provider}
          enabled={!disabled}
          settingsDisabled={settingsDisabled}
          onToggle={() =>
            void updatePreferences({
              disabledProviderIds: disabled
                ? preferences.disabledProviderIds.filter((id) => id !== provider.id)
                : [...preferences.disabledProviderIds, provider.id]
            })
          }
          onEdit={(trigger) => {
            setSaveFailed(false)
            // Reopening during the exit transition must start from the saved values.
            setEditor((previous) => ({
              provider,
              trigger,
              revision: (previous?.revision ?? 0) + 1
            }))
          }}
        />
      </InstalledAgentSettingsRow>
    ) : (
      <AgentInspectionRow
        item={item}
        maintenance={controls}
        key={provider.id}
        provider={provider}
      />
    )
  }

  return (
    <div className="agent-settings-pane">
      <h3 id="agent-defaults-heading" className="settings-group-title">
        {t('settings.agents.preferences')}
      </h3>
      <section
        className="agent-settings-preferences settings-group-surface"
        aria-labelledby="agent-defaults-heading"
      >
        <div className="agent-settings-preference-row" data-setting="settings.agents.defaultAgent">
          <strong>{t('settings.agents.defaultAgent')}</strong>
          <ChoiceSelect
            label={t('settings.agents.defaultAgent')}
            align="end"
            menuClassName="pref-choice-menu agent-settings-portal"
            active={preferencesStatus === 'ready' && defaultOptions.length > 0}
            value={selected?.value ?? defaultPlaceholder()}
            options={defaultOptions}
            onChange={(id) => void updatePreferences({ defaultProviderId: id })}
          />
        </div>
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
                onClick={() => void updatePreferences({ permissionMode: mode })}
              >
                {t(`settings.agents.permission.${mode}`)}
              </button>
            ))}
          </div>
        </div>
      </section>

      {preferencesStatus === 'unavailable' && <AgentPreferencesRetry onRetry={onRetry} />}
      {saveFailed && (
        <div className="agent-settings-error" role="alert">
          {t('settings.agents.saveFailed')}
        </div>
      )}
      {editor && (
        <AgentLaunchDialog
          key={editor.revision}
          provider={editor.provider}
          trigger={editor.trigger}
          overrides={preferences.providerOverrides}
          disabled={settingsDisabled}
          onSave={(providerOverrides) => onPreferencesChange({ providerOverrides })}
          onExitComplete={() => setEditor(undefined)}
        />
      )}

      {catalog.status === 'loading' && !hasStartupResults ? (
        <div className="agent-settings-state" role="status" aria-busy="true">
          {t('settings.agents.loading')}
        </div>
      ) : (
        <div className="agent-settings-catalog">
          {groups.unconfirmed.length > 0 ? (
            <div className="agent-settings-list settings-group-surface" role="status">
              {groups.unconfirmed.map(renderProvider)}
            </div>
          ) : null}
          <AgentSettingsSectionHeader
            count={groups.installed.length || (groups.checking ? null : 0)}
            titleKey="settings.agents.installed"
          >
            {checkError ? (
              <span className="agent-settings-row__status" role="alert">
                {checkError}
              </span>
            ) : groups.checking && !hasStartupResults && !isRefreshing ? (
              <span className="agent-settings-row__status" role="status">
                {t('settings.agents.checking')}
              </span>
            ) : null}
            {catalog.status === 'ready' && updates.length > 1 ? (
              <button
                type="button"
                className="agent-settings-maintain settings-action"
                disabled={checking}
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
                if (catalog.status === 'unavailable') catalog.retry()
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
            <div className="agent-settings-list settings-group-surface">
              {groups.installed.map(renderProvider)}
            </div>
          ) : !groups.checking ? (
            <div className="agent-settings-list__empty">{t('settings.agents.noneInstalled')}</div>
          ) : null}
          <AgentSettingsSectionHeader
            count={groups.missing.length || (groups.checking ? null : 0)}
            titleKey="settings.agents.status.missing"
          />
          {groups.missing.length > 0 ? (
            <div className="agent-settings-list settings-group-surface">
              {groups.missing.map(renderProvider)}
            </div>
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
  readonly count: number | null
  readonly titleKey: 'settings.agents.installed' | 'settings.agents.status.missing'
}) {
  const { t } = useI18n()
  const title = t(titleKey)
  return (
    <header data-setting={titleKey} className="agent-settings-section-header">
      <h3>
        {title}
        {count !== null && <span className="agent-settings-count">{count}</span>}
      </h3>
      {children}
    </header>
  )
}

function InstalledAgentSettingsRow({
  children,
  maintenance,
  disabled,
  isDefault,
  provider
}: {
  readonly children: ReactNode
  readonly disabled: boolean
  readonly isDefault: boolean
  readonly maintenance: ReactNode
  readonly provider: AgentProviderDescriptor
}) {
  const { t } = useI18n()
  return (
    <article
      aria-label={provider.displayName}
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
          {isDefault || disabled ? (
            <span className="agent-settings-row__badge">
              {t(disabled ? 'settings.agents.disabled' : 'settings.agents.default')}
            </span>
          ) : null}
        </span>
        <span className="agent-settings-row__actions">
          {maintenance}
          {children}
        </span>
      </div>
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
          {showGuide ? <ProviderDocumentationLink provider={provider} /> : null}
        </span>
      </div>
    </article>
  )
}

function ProviderDocumentationLink({ provider }: { readonly provider: AgentProviderDescriptor }) {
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
      {t('settings.agents.installGuide')}
      <ArrowSquareOutIcon size={13} weight="bold" aria-hidden="true" />
    </a>
  )
}
