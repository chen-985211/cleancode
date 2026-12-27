import type { ReactNode } from 'react'
import { useAgentCreationProviders } from '../../../src/contexts/agent/presentation/view-models/useAgentCreationProviders'
import {
  WorkspaceSettingsContext,
  useWorkspaceSettingsScope
} from '../../../src/presentation/app-shell/coordinators/useWorkspaceSettings'

export function WorkspaceSettingsHarness({
  children,
  open = true
}: {
  children: ReactNode
  open?: boolean
}) {
  const workspace = useWorkspaceSettingsScope(useAgentCreationProviders(), open)
  return (
    <WorkspaceSettingsContext.Provider value={workspace}>
      {children}
    </WorkspaceSettingsContext.Provider>
  )
}
