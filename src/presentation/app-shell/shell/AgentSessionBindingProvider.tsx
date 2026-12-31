import { useEffect, useState, type ReactNode } from 'react'

import type { TerminalSurfaceRegistry } from '../../../contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'
import { AgentSessionBindingContext } from '../coordinators/agentSessionBindingContext'
import { AgentSessionBindingStore } from '../coordinators/agentSessionBindingStore'

export function AgentSessionBindingProvider({
  children,
  registry
}: {
  readonly children: ReactNode
  readonly registry: TerminalSurfaceRegistry
}) {
  const [store] = useState(() => new AgentSessionBindingStore(registry))
  useEffect(
    () => window.cleancode?.onAgentRuntimeChanged?.((event) => store.accept(event)),
    [store]
  )
  return (
    <AgentSessionBindingContext.Provider value={store}>
      {children}
    </AgentSessionBindingContext.Provider>
  )
}
