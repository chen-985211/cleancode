import {
  useWorkspaceSettingsScope,
  WorkspaceSettingsContext
} from '../../coordinators/useWorkspaceSettings'
import type { ReactNode, RefObject } from 'react'
import type {
  ApplicationShortcutBindings,
  ShortcutPlatform
} from '../shortcuts/applicationShortcuts'
import { ApplicationSettingsRoot } from './ApplicationSettingsRoot'
import type { useAgentCreationProviders } from '../../../../contexts/agent/presentation/view-models/useAgentCreationProviders'
import type { useApplicationSettingsNavigation } from './useApplicationSettingsNavigation'
import type { useApplicationShortcutPreference } from '../shortcuts/useApplicationShortcutPreference'
import type { TerminalWorkflowBuildMode } from './terminalWorkflowBuildPreference'
import type { CanvasNodeFocusMode } from './canvasNodeFocusPreference'

export function AppShellSettings({
  restoreFocusRef,
  zoomOnBlankClick,
  changeZoomOnBlankClick,
  nodeFocusMode,
  changeNodeFocusMode,
  workspaceDefaultsSettings,
  agentCreation,
  applicationSettings,
  bindings,
  changeBinding,
  changeFollowQuickExecutionTarget,
  changeReduceVisualNoise,
  changeTerminalScrollback,
  changeTerminalWorkflowBuildMode,
  followQuickExecutionTarget,
  resetAllBindings,
  reduceVisualNoise,
  shortcutPlatform,
  terminalScrollbackRows,
  terminalWorkflowBuildMode
}: {
  readonly restoreFocusRef?: RefObject<HTMLButtonElement | null>
  readonly zoomOnBlankClick: boolean
  readonly changeZoomOnBlankClick: (enabled: boolean) => void
  readonly nodeFocusMode: CanvasNodeFocusMode
  readonly changeNodeFocusMode: (mode: CanvasNodeFocusMode) => void
  readonly workspaceDefaultsSettings: ReactNode
  readonly agentCreation: ReturnType<typeof useAgentCreationProviders>
  readonly applicationSettings: ReturnType<typeof useApplicationSettingsNavigation>
  readonly bindings: ApplicationShortcutBindings
  readonly changeBinding: (
    ...args: Parameters<ReturnType<typeof useApplicationShortcutPreference>['changeBinding']>
  ) => void
  readonly changeFollowQuickExecutionTarget: (followQuickExecutionTarget: boolean) => void
  readonly changeReduceVisualNoise: (reduceVisualNoise: boolean) => void
  readonly changeTerminalScrollback: (rows: 1000 | 5000 | 10000) => void
  readonly changeTerminalWorkflowBuildMode: (mode: TerminalWorkflowBuildMode) => void
  readonly followQuickExecutionTarget: boolean
  readonly resetAllBindings: () => void
  readonly reduceVisualNoise: boolean
  readonly shortcutPlatform: ShortcutPlatform
  readonly terminalScrollbackRows: 1000 | 5000 | 10000
  readonly terminalWorkflowBuildMode: TerminalWorkflowBuildMode
}) {
  const workspace = useWorkspaceSettingsScope(agentCreation, applicationSettings.isOpen)
  return (
    <ApplicationSettingsRoot
      restoreFocusRef={restoreFocusRef}
      zoomOnBlankClick={zoomOnBlankClick}
      onZoomOnBlankClickChange={changeZoomOnBlankClick}
      nodeFocusMode={nodeFocusMode}
      onNodeFocusModeChange={changeNodeFocusMode}
      workspaceDefaultsSettings={
        <WorkspaceSettingsContext.Provider value={workspace}>
          {workspaceDefaultsSettings}
        </WorkspaceSettingsContext.Provider>
      }
      agentProviderPreferences={agentCreation.agentProviderPreferences.state.preferences}
      agentProviderPreferencesStatus={agentCreation.agentProviderPreferences.state.status}
      bindings={bindings}
      defaultAgentProviderId={agentCreation.effectiveAgentProviderId}
      discoveredAgentProviders={agentCreation.creatableAgentProviders.state.providers}
      initialPane={applicationSettings.initialPane}
      isOpen={applicationSettings.isOpen}
      platform={shortcutPlatform}
      onBindingChange={changeBinding}
      onClose={applicationSettings.close}
      onOpen={applicationSettings.open}
      onAgentPreferencesRetry={agentCreation.agentProviderPreferences.refresh}
      onAgentProviderPreferencesChange={agentCreation.agentProviderPreferences.update}
      onAgentProvidersRefresh={() => agentCreation.creatableAgentProviders.refresh(true)}
      onResetAll={resetAllBindings}
      followQuickExecutionTarget={followQuickExecutionTarget}
      onFollowQuickExecutionTargetChange={changeFollowQuickExecutionTarget}
      reduceVisualNoise={reduceVisualNoise}
      onReduceVisualNoiseChange={changeReduceVisualNoise}
      terminalScrollbackRows={terminalScrollbackRows}
      onTerminalScrollbackChange={changeTerminalScrollback}
      terminalWorkflowBuildMode={terminalWorkflowBuildMode}
      onTerminalWorkflowBuildModeChange={changeTerminalWorkflowBuildMode}
    />
  )
}
