import { useState } from 'react'
import { useI18n } from '../../../../presentation/i18n/useI18n'

export function AgentPreferencesRetry({ onRetry }: { onRetry?: () => Promise<void> }) {
  const { t } = useI18n()
  const [pending, setPending] = useState(false)
  return (
    <div className="agent-settings-error agent-preferences-retry" role="status">
      <span>{t('settings.agents.preferencesUnavailable')}</span>
      {onRetry && (
        <button
          type="button"
          className="settings-action"
          disabled={pending}
          onClick={() => {
            setPending(true)
            void onRetry().finally(() => setPending(false))
          }}
        >
          {t('settings.retry')}
        </button>
      )}
    </div>
  )
}
