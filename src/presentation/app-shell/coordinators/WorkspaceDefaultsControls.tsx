import { useState, useSyncExternalStore } from 'react'
import { AgentProviderIcon } from '../../../contexts/agent/presentation/components/AgentProviderIcon'
import type { WorkspaceInitializationSnapshot } from '../../../contexts/project/application/dto/WorkspaceInitializationDetails'
import { WorkspaceDefaultsEditor } from '../../../contexts/project/presentation/components/WorkspaceDefaultsEditor'
import { useI18n } from '../../i18n/useI18n'
import { resolveUserFacingErrorMessage } from '../../shared/errors/appErrorMessages'
import { useSettingsQuery } from '../app-features/settings/SettingsQuery'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'
import { WorkspaceCreationRecovery } from './WorkspaceCreationRecovery'
import type { WorkspaceDefaultsAutosave } from './WorkspaceDefaultsAutosave'
import { useWorkspaceSettings } from './useWorkspaceSettings'

function ReadFailure({ message, retry }: { message: string; retry: () => Promise<unknown> }) {
  const { t } = useI18n()
  const [retrying, setRetrying] = useState(false)
  return (
    <div role="alert" className="workspace-defaults-save-status">
      <span className="workspace-defaults-error">{message}</span>
      <button
        type="button"
        className="settings-action"
        disabled={retrying}
        onClick={() => {
          setRetrying(true)
          void retry().finally(() => setRetrying(false))
        }}
      >
        {t('workspaceDefaults.retry')}
      </button>
    </div>
  )
}

export function WorkspaceDefaultsDialogLoader({
  workbench,
  onResume,
  onCancel,
  autosaveStore
}: {
  readonly autosaveStore: WorkspaceDefaultsAutosave
  readonly workbench: WorkbenchSnapshot
  readonly onResume: (operation: WorkspaceInitializationSnapshot) => Promise<void>
  readonly onCancel: (operation: WorkspaceInitializationSnapshot) => Promise<void>
}) {
  const { t } = useI18n()
  const { directory, id } = workbench.project
  const { project, global, agents, open } = useWorkspaceSettings(id, directory, autosaveStore)
  const state = useSyncExternalStore(autosaveStore.subscribe, () => autosaveStore.get(directory))
  const defaults = useSettingsQuery(project.defaults, open)
  const local = useSettingsQuery(project.templates, open)
  const shared = useSettingsQuery(global, open)
  const operations = useSettingsQuery(project.operations, open)
  const defaultsError = defaults.status === 'error' && (
    <ReadFailure
      message={resolveUserFacingErrorMessage(defaults.error, 'workspaceDefaults.failed', t)}
      retry={() => project.defaults.load(true)}
    />
  )
  if (!state)
    return (
      <div className="workspace-defaults-dialog" aria-busy={!defaultsError}>
        {defaultsError || <p role="status">{t('workspaceDefaults.loading')}</p>}
      </div>
    )
  const { agentProviderPreferences, creatableAgentProviders, enabledCreatableAgentProviders } =
    agents
  const preferencesFailed = agentProviderPreferences.state.status === 'unavailable'
  const discoveryFailed = creatableAgentProviders.state.status === 'error'
  const loading = (
    <span role="status" className="workspace-defaults-read-status">
      {t('settings.reading')}
    </span>
  )
  const agentStatus =
    preferencesFailed || discoveryFailed ? (
      <ReadFailure
        message={t('workspaceDefaults.agentsFailed')}
        retry={() =>
          Promise.all([
            preferencesFailed && agentProviderPreferences.refresh(),
            discoveryFailed && creatableAgentProviders.refresh()
          ])
        }
      />
    ) : agentProviderPreferences.state.status === 'loading' ||
      creatableAgentProviders.state.status === 'loading' ? (
      loading
    ) : null
  const templateStatus =
    local.status === 'error' || shared.status === 'error' ? (
      <ReadFailure
        message={t('workspaceDefaults.templatesFailed')}
        retry={() =>
          Promise.all([
            local.status === 'error' && project.templates.load(true),
            shared.status === 'error' && global.load(true)
          ])
        }
      />
    ) : !local.data || !shared.data ? (
      loading
    ) : null

  return (
    <WorkspaceDefaultsEditor
      projectDirectory={directory}
      defaults={state.value}
      agentStatus={agentStatus}
      templateStatus={templateStatus}
      templates={local.data && shared.data ? [...local.data, ...shared.data] : undefined}
      providers={
        agentStatus
          ? undefined
          : enabledCreatableAgentProviders.map(({ descriptor }) => ({
              id: descriptor.id,
              name: descriptor.displayName,
              icon: <AgentProviderIcon icon={descriptor.icon} />
            }))
      }
      recovery={
        <>
          {defaultsError}
          {operations.status === 'error' ? (
            <ReadFailure
              message={t('workspaceDefaults.recoveryFailed')}
              retry={() => project.operations.load(true)}
            />
          ) : (
            <WorkspaceCreationRecovery
              operations={operations.data ?? []}
              onResume={onResume}
              onCancel={async (operation) => {
                await onCancel(operation)
                await project.operations.load(true)
              }}
            />
          )}
        </>
      }
      autosave={{
        status: state.status,
        error: state.error,
        onChange: (value) => autosaveStore.edit(directory, value),
        onRetry: () => {
          void autosaveStore.retry(directory).catch(() => undefined)
        }
      }}
    />
  )
}
