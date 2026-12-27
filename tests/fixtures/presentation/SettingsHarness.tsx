import type { useAgentProviderPreferences } from '../../../src/contexts/agent/presentation/view-models/useAgentProviderPreferences'
import { useState, type ReactNode } from 'react'
import { ApplicationSettingsRoot } from '../../../src/presentation/app-shell/app-features/settings/ApplicationSettingsRoot'
import {
  defaultApplicationShortcutBindings,
  type ApplicationShortcutBinding,
  type ApplicationShortcutBindings,
  type ApplicationShortcutCommand
} from '../../../src/presentation/app-shell/app-features/shortcuts/applicationShortcuts'

export function SettingsHarness({
  agentPreferences,
  initiallyOpen = false,
  platform = 'mac',
  workspaceDefaultsSettings
}: {
  readonly agentPreferences?: ReturnType<typeof useAgentProviderPreferences>
  readonly initiallyOpen?: boolean
  readonly platform?: 'mac' | 'other'
  readonly workspaceDefaultsSettings?: ReactNode
}) {
  const [isOpen, setIsOpen] = useState(initiallyOpen)
  const [bindings, setBindings] = useState<ApplicationShortcutBindings>(
    defaultApplicationShortcutBindings
  )
  const [terminalScrollbackRows, setTerminalScrollbackRows] = useState<1000 | 5000 | 10000>(1000)
  const [terminalWorkflowBuildMode, setTerminalWorkflowBuildMode] = useState<
    'progressive' | 'simultaneous'
  >('progressive')
  const [reduceVisualNoise, setReduceVisualNoise] = useState(true)
  const [followQuickExecutionTarget, setFollowQuickExecutionTarget] = useState(true)
  const [nodeFocusMode, setNodeFocusMode] = useState<'center' | 'preserve-view'>('center')
  const [zoomOnBlankClick, setZoomOnBlankClick] = useState(true)

  const changeBinding = (
    command: ApplicationShortcutCommand,
    binding: ApplicationShortcutBinding | null
  ): void => {
    setBindings((current) => ({ ...current, [command]: binding }))
  }

  return (
    <ApplicationSettingsRoot
      agentProviderPreferences={agentPreferences?.state.preferences}
      agentProviderPreferencesStatus={agentPreferences?.state.status}
      onAgentPreferencesRetry={agentPreferences?.refresh}
      onAgentProviderPreferencesChange={agentPreferences?.update}
      initialPane="shortcuts"
      nodeFocusMode={nodeFocusMode}
      onNodeFocusModeChange={setNodeFocusMode}
      workspaceDefaultsSettings={workspaceDefaultsSettings}
      bindings={bindings}
      isOpen={isOpen}
      platform={platform}
      onBindingChange={changeBinding}
      onClose={() => setIsOpen(false)}
      onOpen={() => setIsOpen(true)}
      onResetAll={() => setBindings(defaultApplicationShortcutBindings)}
      reduceVisualNoise={reduceVisualNoise}
      onReduceVisualNoiseChange={setReduceVisualNoise}
      followQuickExecutionTarget={followQuickExecutionTarget}
      onFollowQuickExecutionTargetChange={setFollowQuickExecutionTarget}
      zoomOnBlankClick={zoomOnBlankClick}
      onZoomOnBlankClickChange={setZoomOnBlankClick}
      terminalScrollbackRows={terminalScrollbackRows}
      onTerminalScrollbackChange={setTerminalScrollbackRows}
      terminalWorkflowBuildMode={terminalWorkflowBuildMode}
      onTerminalWorkflowBuildModeChange={setTerminalWorkflowBuildMode}
    />
  )
}
