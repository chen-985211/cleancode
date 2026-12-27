import { AgentPreferencesRetry } from './AgentPreferencesRetry'
import { useRef, useState } from 'react'
import { agentMcpToolCatalog } from '../../application/dto/AgentMcpToolCatalog'
import { defaultAgentProviderPreferences } from '../../application/dto/AgentProviderPreferencesDefaults'
import type { UpdateAgentProviderPreferencesCommand } from '../../application/use-cases/UpdateAgentProviderPreferencesUseCase'
import type { AgentProviderPreferencesSnapshot } from '../../domain/aggregates/AgentProviderPreferences'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { ApplicationSettingsSwitch } from '../../../../presentation/shared/components/ApplicationSettingsSwitch'
import { AgentMcpToolCategory } from './AgentMcpToolCategory'

export function AgentMcpSettingsPane({
  preferences = defaultAgentProviderPreferences,
  preferencesStatus = 'ready',
  onRetry,
  onPreferencesChange
}: {
  readonly preferences?: AgentProviderPreferencesSnapshot
  readonly onRetry?: () => Promise<void>
  readonly preferencesStatus?: 'loading' | 'ready' | 'unavailable'
  readonly onPreferencesChange: (
    command: UpdateAgentProviderPreferencesCommand
  ) => Promise<void> | void
}) {
  const { t } = useI18n()
  const [pending, setPending] = useState(false)
  const pendingRef = useRef(false)
  const [failed, setFailed] = useState(false)
  const disabled = pending || preferencesStatus !== 'ready'
  async function update(command: UpdateAgentProviderPreferencesCommand): Promise<void> {
    if (disabled || pendingRef.current) return
    pendingRef.current = true
    setPending(true)
    setFailed(false)
    try {
      await onPreferencesChange(command)
    } catch {
      setFailed(true)
    } finally {
      pendingRef.current = false
      setPending(false)
    }
  }
  return (
    <div className="mcp-settings-pane" aria-busy={pending}>
      <div role="group" aria-labelledby="mcp-defaults-heading">
        <h3 className="settings-group-title" id="mcp-defaults-heading">
          {t('settings.mcp.defaults')}
        </h3>
        <div
          className="mcp-settings-default settings-group-surface"
          data-setting="settings.agents.defaultMcp"
        >
          <strong>{t('settings.agents.defaultMcp')}</strong>
          <ApplicationSettingsSwitch
            checked={preferences.defaultCleancodeMcpEnabled}
            disabled={preferencesStatus !== 'ready'}
            aria-disabled={pending || undefined}
            label={t('settings.agents.defaultMcp')}
            onClick={() =>
              void update({ defaultCleancodeMcpEnabled: !preferences.defaultCleancodeMcpEnabled })
            }
          />
        </div>
      </div>
      {preferencesStatus === 'loading' && (
        <p className="mcp-settings-hint" role="status">
          {t('settings.mcp.loading')}
        </p>
      )}
      {preferencesStatus === 'unavailable' && <AgentPreferencesRetry onRetry={onRetry} />}
      {failed ? (
        <p className="mcp-settings-error" role="alert">
          {t('settings.mcp.saveFailed')}
        </p>
      ) : null}
      <div role="group" aria-labelledby="mcp-categories-heading">
        <h3 className="settings-group-title" id="mcp-categories-heading">
          {t('settings.mcp.categories')}
        </h3>
        <div className="mcp-settings-categories">
          {agentMcpToolCatalog.map((category) => (
            <AgentMcpToolCategory
              key={category.id}
              category={category}
              checked={preferences.mcpToolCategories[category.id]}
              disabled={preferencesStatus !== 'ready'}
              pending={pending}
              onToggle={() =>
                void update({
                  mcpToolCategories: {
                    ...preferences.mcpToolCategories,
                    [category.id]: !preferences.mcpToolCategories[category.id]
                  }
                })
              }
            />
          ))}
        </div>
      </div>
    </div>
  )
}
