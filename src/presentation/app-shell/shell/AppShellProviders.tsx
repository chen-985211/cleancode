import { useCallback, useEffect, type ReactNode } from 'react'
import { AgentSessionBindingProvider } from './AgentSessionBindingProvider'

import type { AgentTurnCompletedEvent } from '../../../contexts/agent/application/dto/AgentActivityProtocol'
import { AgentActivityObserver } from '../../../contexts/agent/presentation/components/AgentActivityObserver'
import type { AgentActivityNavigationTarget } from '../../../contexts/agent/presentation/view-models/AgentActivityNavigationTarget'
import { AgentProviderStateProvider } from '../../../contexts/agent/presentation/components/AgentProviderStateProvider'
import { TerminalSurfaceRegistryProvider } from '../../../contexts/run/presentation/components/TerminalSurfaceRegistryProvider'
import type { TerminalSurfaceRegistry } from '../../../contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'
import type { AppNotificationController } from '../../shared/notifications/appNotifications'

export function AppShellProviders({
  children,
  notifications,
  onAgentActivityNavigate = ignoreAgentActivityNavigate,
  terminalSurfaceRegistry
}: {
  readonly children: ReactNode
  readonly notifications: AppNotificationController
  readonly onAgentActivityNavigate?: (target: AgentActivityNavigationTarget) => void
  readonly terminalSurfaceRegistry: TerminalSurfaceRegistry
}) {
  useEffect(
    () =>
      window.cleancode?.onMemoryPressure?.((pressure) =>
        terminalSurfaceRegistry.updateMemoryPressure(pressure)
      ),
    [terminalSurfaceRegistry]
  )
  const waitForCompletionPresentation = useCallback(
    (completion: AgentTurnCompletedEvent) =>
      terminalSurfaceRegistry.waitForOutputSettled(completion.identity.terminal),
    [terminalSurfaceRegistry]
  )

  return (
    <AgentProviderStateProvider>
      <TerminalSurfaceRegistryProvider registry={terminalSurfaceRegistry}>
        <AgentSessionBindingProvider registry={terminalSurfaceRegistry}>
          <AgentActivityObserver
            notifications={notifications}
            onNavigate={onAgentActivityNavigate}
            waitForCompletionPresentation={waitForCompletionPresentation}
          >
            {children}
          </AgentActivityObserver>
        </AgentSessionBindingProvider>
      </TerminalSurfaceRegistryProvider>
    </AgentProviderStateProvider>
  )
}

const ignoreAgentActivityNavigate = (): void => undefined
