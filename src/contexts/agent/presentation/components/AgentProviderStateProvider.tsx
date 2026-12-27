import { useEffect, useState, type ReactNode } from 'react'

import { AgentMaintenanceContext, AgentMaintenanceStore } from '../view-models/useAgentMaintenance'
import {
  AgentProviderStateContext,
  AgentProviderStateStore
} from '../view-models/useAgentProviderState'
import {
  AgentProviderCatalogContext,
  AgentProviderCatalogStore
} from '../view-models/useAgentProviderCatalog'

export function AgentProviderStateProvider({ children }: { readonly children: ReactNode }) {
  const [store] = useState(() => new AgentProviderStateStore())
  const [catalog] = useState(() => new AgentProviderCatalogStore())
  const [maintenance] = useState(() => new AgentMaintenanceStore())
  useEffect(
    () => () => {
      maintenance.dispose()
      catalog.dispose()
      store.dispose()
    },
    [catalog, maintenance, store]
  )

  return (
    <AgentProviderCatalogContext.Provider value={catalog}>
      <AgentProviderStateContext.Provider value={store}>
        <AgentMaintenanceContext.Provider value={maintenance}>
          {children}
        </AgentMaintenanceContext.Provider>
      </AgentProviderStateContext.Provider>
    </AgentProviderCatalogContext.Provider>
  )
}
