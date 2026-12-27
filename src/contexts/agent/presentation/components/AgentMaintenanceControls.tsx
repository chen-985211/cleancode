import { ArrowRightIcon } from '@phosphor-icons/react/dist/csr/ArrowRight'
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check'
import { CircleNotchIcon } from '@phosphor-icons/react/dist/csr/CircleNotch'

import { useI18n } from '../../../../presentation/i18n/useI18n'
import type {
  AgentMaintenanceCommand,
  AgentMaintenanceItem
} from '../../application/dto/AgentMaintenance'

export function AgentMaintenanceControls({
  item,
  name,
  send
}: {
  readonly item: AgentMaintenanceItem
  readonly name: string
  readonly send: (command: AgentMaintenanceCommand) => Promise<void>
}) {
  const { t } = useI18n()
  const { phase, action, version, latest, status, error } = item
  const busy = phase !== 'idle' && phase !== 'checking'
  const installed = status === 'installed' || status === 'upgrade_required'
  const label =
    action === 'install'
      ? t(error ? 'settings.agents.retryInstall' : 'settings.agents.installAgent', { agent: name })
      : t(error ? 'settings.agents.retryUpdate' : 'settings.agents.updateAgent', { agent: name })
  return (
    <span className="agent-maintenance" role="status">
      {error ? (
        <span className="agent-maintenance__error">{t(`settings.agents.error.${error}`)}</span>
      ) : installed && version ? (
        <span className="agent-maintenance__version">
          <span>{version}</span>
          {action === 'update' && latest ? (
            <>
              <ArrowRightIcon size={12} aria-hidden="true" />
              <span>{latest}</span>
            </>
          ) : phase === 'idle' && status === 'installed' && latest ? (
            <span role="img" aria-label={t('settings.agents.current')}>
              <CheckIcon size={13} weight="bold" aria-hidden="true" />
            </span>
          ) : null}
        </span>
      ) : null}
      {busy ? (
        <span className="agent-settings-row__status">
          <CircleNotchIcon className="agent-settings-spinner" size={13} aria-hidden="true" />
          {t(
            phase === 'installing'
              ? 'settings.agents.installing'
              : phase === 'updating'
                ? 'settings.agents.updating'
                : 'settings.agents.queued'
          )}
        </span>
      ) : action && phase === 'idle' ? (
        <button
          type="button"
          className="agent-settings-maintain settings-action"
          aria-label={label}
          onClick={() => void send({ type: action, providerIds: [item.providerId] })}
        >
          {t(
            error
              ? 'settings.agents.retry'
              : action === 'install'
                ? 'settings.agents.install'
                : 'settings.agents.update'
          )}
        </button>
      ) : phase === 'checking' && status !== 'checking' ? (
        <CircleNotchIcon
          className="agent-settings-spinner"
          size={13}
          aria-label={t('settings.agents.checking')}
        />
      ) : null}
    </span>
  )
}
