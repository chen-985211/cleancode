import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'

import { AppShell } from './AppShell'
import type {
  AgentActivityNavigationRequest,
  AgentActivityNavigationTarget
} from '../types/agentActivityNavigation'
import { I18nProvider } from '../../i18n/I18nProvider'
import { NotificationProvider } from '../app-features/notifications/NotificationProvider'
import { TooltipProvider } from '../../shared/components/Tooltip'
import { useNotifications } from '../app-features/notifications/useNotifications'
import { ApplicationQuitConfirmationBridge } from './lifecycle/ApplicationQuitConfirmationBridge'
import { ApplicationUpdateProvider } from '../app-features/updates/ApplicationUpdateProvider'
import { useWorkspaceFileExit } from '../../../contexts/project/presentation/components/workspace-files/useWorkspaceFileExit'

export function AppShellRoot() {
  const nextNavigationRequestIdRef = useRef(0)
  const [navigationRequest, setNavigationRequest] = useState<AgentActivityNavigationRequest | null>(
    null
  )
  const navigateToAgentActivity = useCallback((target: AgentActivityNavigationTarget): void => {
    nextNavigationRequestIdRef.current += 1
    setNavigationRequest({ ...target, requestId: nextNavigationRequestIdRef.current })
  }, [])
  const handleAgentActivityNavigation = useCallback((requestId: number): void => {
    setNavigationRequest((current) => (current?.requestId === requestId ? null : current))
  }, [])

  return (
    <I18nProvider>
      <ApplicationQuitConfirmationBridge />
      <TooltipProvider>
        <ApplicationUpdateProvider>
          <NotificationProvider>
            <NotifiedAppShell
              navigationRequest={navigationRequest}
              onAgentActivityNavigate={navigateToAgentActivity}
              onNavigationHandled={handleAgentActivityNavigation}
            />
          </NotificationProvider>
        </ApplicationUpdateProvider>
      </TooltipProvider>
    </I18nProvider>
  )
}

function NotifiedAppShell({
  navigationRequest,
  onAgentActivityNavigate,
  onNavigationHandled
}: {
  readonly navigationRequest: AgentActivityNavigationRequest | null
  readonly onAgentActivityNavigate: (target: AgentActivityNavigationTarget) => void
  readonly onNavigationHandled: (requestId: number) => void
}) {
  const notifications = useNotifications()
  const { t } = useI18n()
  useEffect(
    () =>
      window.cleancode?.preferences?.onShellFallback?.(() => {
        notifications.notify({ kind: 'warning', title: t('settings.term.shellFallback') })
      }),
    [notifications, t]
  )
  useEffect(
    () =>
      window.cleancode?.preferences?.onBrowserFallback?.(() => {
        notifications.notify({ kind: 'warning', title: t('settings.browser.fallback') })
      }),
    [notifications, t]
  )
  useWorkspaceFileExit(notifications.notify)

  return (
    <AppShell
      agentActivityNavigationRequest={navigationRequest}
      notifications={notifications}
      onAgentActivityNavigate={onAgentActivityNavigate}
      onAgentActivityNavigationHandled={onNavigationHandled}
    />
  )
}
