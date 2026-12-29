import { NotificationSettingsPane } from './NotificationSettingsPane'
import { useSettingsSearchTarget } from './useSettingsSearchTarget'
import { ShortcutSettingsPane, type ShortcutSettingsHandle } from './ShortcutSettingsPane'
import { useThemePreference } from './useThemePreference'
import { useDesktopSettingsPreload } from './useDesktopPreferences'
import { useSettingsFontPreload } from './useSettingsFonts'
import { PreferenceSaveNotice } from './PreferenceSaveNotice'
import { PreferenceGroup } from './PreferenceRow'
import {
  InterfacePreferences,
  GeneralSettingsPane,
  InterfaceSettingsPane
} from './InterfacePreferences'
import { AgentMcpSettingsPane } from '../../../../contexts/agent/presentation/components/AgentMcpSettingsPane'
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft'
import Settings01Icon from '@hugeicons/core-free-icons/Settings01Icon'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'

import type {
  ApplicationShortcutBinding,
  ApplicationShortcutBindings,
  ApplicationShortcutCommand,
  ShortcutPlatform
} from '../shortcuts/applicationShortcuts'
import { applicationShortcutTooltip } from '../shortcuts/applicationShortcutTooltips'
import { useI18n } from '../../../i18n/useI18n'
import { OverlaySurfaceMotion } from '../../shell/AppShellSurfaceMotion'
import { TooltipLabel } from '../../../shared/components/Tooltip'
import type { TerminalScrollbackRows } from '../../../../contexts/run/application/dto/TerminalRuntimeSettings'
import { TerminalPreviewScope } from './SettingsTerminalPreview'
import { TerminalSettingsPane } from './TerminalSettingsPane'
import { AgentSettingsPane } from '../../../../contexts/agent/presentation/components/AgentSettingsPane'
import { useAgentSettingsPreload } from '../../../../contexts/agent/presentation/view-models/useAgentMaintenance'
import type { CreatableAgentProviderSnapshot } from '../../../../contexts/agent/application/dto/AgentProviderDiscoverySnapshot'
import type { UpdateAgentProviderPreferencesCommand } from '../../../../contexts/agent/application/use-cases/UpdateAgentProviderPreferencesUseCase'
import type { AgentProviderPreferencesSnapshot } from '../../../../contexts/agent/domain/aggregates/AgentProviderPreferences'
import type { TerminalWorkflowBuildMode } from './terminalWorkflowBuildPreference'
import type { CanvasNodeFocusMode } from './canvasNodeFocusPreference'
import { CanvasSettingsPane } from './CanvasSettingsPane'
import { TodoSettingsPane } from '../../../../contexts/todo/presentation/TodoSettingsPane'
import { ApplicationSettingsPaneTransition } from './ApplicationSettingsPaneTransition'
import { ApplicationDiagnosticsPane } from './ApplicationDiagnosticsPane'
import { AboutSettingsPane } from './AboutSettingsPane'
import { ApplicationSettingsNavigation } from './ApplicationSettingsNavigation'
import type { ApplicationSettingsPane } from './applicationSettingsPaneMotion'
import { useInterruptibleSurfaceFocusRestore } from '../../../shared/hooks/useInterruptibleSurfaceFocusRestore'
import { useToolbarUtilityButtonMotion } from '../../../shared/hooks/useToolbarUtilityButtonMotion'

export type { ApplicationSettingsPane } from './applicationSettingsPaneMotion'

interface ApplicationSettingsRootProps {
  readonly restoreFocusRef?: RefObject<HTMLButtonElement | null>
  readonly zoomOnBlankClick: boolean
  readonly onZoomOnBlankClickChange: (enabled: boolean) => void
  readonly nodeFocusMode: CanvasNodeFocusMode
  readonly onNodeFocusModeChange: (mode: CanvasNodeFocusMode) => void
  readonly workspaceDefaultsSettings?: ReactNode
  readonly agentProviderPreferences?: AgentProviderPreferencesSnapshot
  readonly agentProviderPreferencesStatus?: 'loading' | 'ready' | 'unavailable'
  readonly bindings: ApplicationShortcutBindings
  readonly defaultAgentProviderId?: string | null
  readonly discoveredAgentProviders?: readonly CreatableAgentProviderSnapshot[]
  readonly initialPane?: ApplicationSettingsPane
  readonly isOpen: boolean
  readonly platform: ShortcutPlatform
  readonly onBindingChange: (
    command: ApplicationShortcutCommand,
    binding: ApplicationShortcutBinding | null
  ) => void
  readonly onClose: () => void
  readonly onOpen: () => void
  readonly onAgentPreferencesRetry?: () => Promise<void>
  readonly onAgentProviderPreferencesChange?: (
    command: UpdateAgentProviderPreferencesCommand
  ) => Promise<void> | void
  readonly onAgentProvidersRefresh?: () => Promise<void> | void
  readonly onResetAll: () => void
  readonly followQuickExecutionTarget: boolean
  readonly onFollowQuickExecutionTargetChange: (followQuickExecutionTarget: boolean) => void
  readonly reduceVisualNoise: boolean
  readonly onReduceVisualNoiseChange: (reduceVisualNoise: boolean) => void
  readonly terminalScrollbackRows: TerminalScrollbackRows
  readonly onTerminalScrollbackChange: (rows: TerminalScrollbackRows) => void
  readonly terminalWorkflowBuildMode: TerminalWorkflowBuildMode
  readonly onTerminalWorkflowBuildModeChange: (mode: TerminalWorkflowBuildMode) => void
}

export function ApplicationSettingsRoot(props: ApplicationSettingsRootProps) {
  const { t } = useI18n()
  const theme = useThemePreference()
  const shortcutPane = useRef<ShortcutSettingsHandle>(null)
  const openSettingsTooltip = applicationShortcutTooltip(
    'openSettings',
    props.bindings.openSettings,
    props.platform,
    t
  )
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const backButtonRef = useRef<HTMLButtonElement | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(props.onClose)
  const triggerMotionProps = useToolbarUtilityButtonMotion(triggerRef)
  const { beginFocusRestore, cancelFocusRestore, completeFocusRestore } =
    useInterruptibleSurfaceFocusRestore(dialogRef, props.restoreFocusRef ?? triggerRef)
  const [selectedPane, setSelectedPane] = useState<ApplicationSettingsPane | null>(null)
  const activePane = selectedPane ?? props.initialPane ?? 'general'

  const { content, setDestination } = useSettingsSearchTarget(props.isOpen)
  useDesktopSettingsPreload(props.isOpen)
  useSettingsFontPreload(props.isOpen)
  useAgentSettingsPreload(props.isOpen)
  const recoverAgentPreferences = useEffectEvent(() => {
    if (props.agentProviderPreferencesStatus === 'unavailable')
      void props.onAgentPreferencesRetry?.()
  })
  useEffect(() => {
    if (props.isOpen) recoverAgentPreferences()
  }, [props.isOpen])

  const closeSettings = useCallback((): void => {
    shortcutPane.current?.reset()
    beginFocusRestore()
    setDestination(null)
    onCloseRef.current()
  }, [beginFocusRestore, setDestination])

  useEffect(() => {
    onCloseRef.current = props.onClose
  }, [props.onClose])

  useEffect(() => {
    if (!props.isOpen) {
      return undefined
    }

    backButtonRef.current?.focus()
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closeSettings()
      }
    }
    document.addEventListener('keydown', closeOnEscape)

    return () => {
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [closeSettings, props.isOpen])

  return (
    <>
      <TooltipLabel content={openSettingsTooltip} side="top">
        <button
          ref={triggerRef}
          className="application-settings-trigger"
          type="button"
          aria-label={t('settings.open')}
          aria-controls="application-settings-dialog"
          aria-expanded={props.isOpen}
          aria-haspopup="dialog"
          {...triggerMotionProps}
          onClick={() => {
            cancelFocusRestore()
            setSelectedPane(null)
            props.onOpen()
          }}
        >
          <HugeiconsIcon
            icon={Settings01Icon}
            className="toolbar-utility-button"
            size={18}
            absoluteStrokeWidth
            strokeWidth={1.3}
            aria-hidden="true"
          />
        </button>
      </TooltipLabel>
      <InterfacePreferences />
      <OverlaySurfaceMotion
        open={props.isOpen}
        onTransitionEndCapture={(event) => {
          if (event.target !== event.currentTarget) return
          // On reversal Chromium can shorten the fade while the surface is still moving.
          const running = event.currentTarget
            .getAnimations?.()
            .some(
              (animation) => 'transitionProperty' in animation && animation.playState === 'running'
            )
          if (running) event.stopPropagation()
        }}
        onExitComplete={() => {
          setSelectedPane(null)
          completeFocusRestore()
        }}
        id="application-settings-dialog"
        ref={dialogRef}
        className={`application-settings-surface application-settings-surface--${props.platform} overlay-surface-motion overlay-surface-motion--fullscreen`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="application-settings-title"
        onKeyDown={(event) => trapSettingsFocus(event, dialogRef.current)}
      >
        <ApplicationSettingsNavigation
          backButton={
            <TooltipLabel content={t('settings.back')} side="right">
              <button
                ref={backButtonRef}
                className="application-settings-back"
                type="button"
                aria-label={t('settings.back')}
                onClick={closeSettings}
              >
                <ArrowLeftIcon size={16} weight="bold" aria-hidden="true" />
              </button>
            </TooltipLabel>
          }
          activePane={activePane}
          onSearch={() => {
            setDestination(null)
            shortcutPane.current?.stopRecording()
          }}
          onChoose={(target) => {
            shortcutPane.current?.reset()
            setSelectedPane(target.pane)
            setDestination(target)
          }}
          onSelect={(next) => {
            if (next === activePane) return
            setDestination(null)
            setSelectedPane(next)
          }}
        />
        <main ref={content} className="application-settings-content">
          <TerminalPreviewScope>
            <ApplicationSettingsPaneTransition activePane={activePane}>
              {activePane === 'general' ? (
                <GeneralSettingsPane />
              ) : activePane === 'appearance' ? (
                <InterfaceSettingsPane theme={theme}>
                  <CanvasSettingsPane
                    zoomOnBlankClick={props.zoomOnBlankClick}
                    onZoomOnBlankClickChange={props.onZoomOnBlankClickChange}
                    nodeFocusMode={props.nodeFocusMode}
                    onNodeFocusModeChange={props.onNodeFocusModeChange}
                    followQuickExecutionTarget={props.followQuickExecutionTarget}
                    onFollowQuickExecutionTargetChange={props.onFollowQuickExecutionTargetChange}
                    reduceVisualNoise={props.reduceVisualNoise}
                    onReduceVisualNoiseChange={props.onReduceVisualNoiseChange}
                  />
                  <PreferenceGroup titleKey="todo.settings">
                    <TodoSettingsPane />
                  </PreferenceGroup>
                </InterfaceSettingsPane>
              ) : activePane === 'notify' ? (
                <NotificationSettingsPane />
              ) : activePane === 'workspace' ? (
                props.workspaceDefaultsSettings
              ) : activePane === 'agents' ? (
                <AgentSettingsPane
                  defaultProviderId={props.defaultAgentProviderId ?? null}
                  discoveredProviders={props.discoveredAgentProviders}
                  preferences={props.agentProviderPreferences}
                  preferencesStatus={props.agentProviderPreferencesStatus}
                  onRetry={props.onAgentPreferencesRetry}
                  onRefresh={props.onAgentProvidersRefresh ?? noop}
                  onPreferencesChange={props.onAgentProviderPreferencesChange ?? noop}
                />
              ) : activePane === 'mcp' ? (
                <AgentMcpSettingsPane
                  preferences={props.agentProviderPreferences}
                  preferencesStatus={props.agentProviderPreferencesStatus}
                  onRetry={props.onAgentPreferencesRetry}
                  onPreferencesChange={props.onAgentProviderPreferencesChange ?? noop}
                />
              ) : activePane === 'terminal' ? (
                <TerminalSettingsPane
                  scrollbackRows={props.terminalScrollbackRows}
                  onScrollbackChange={props.onTerminalScrollbackChange}
                  terminalWorkflowBuildMode={props.terminalWorkflowBuildMode}
                  onTerminalWorkflowBuildModeChange={props.onTerminalWorkflowBuildModeChange}
                />
              ) : activePane === 'diagnostics' ? (
                <ApplicationDiagnosticsPane />
              ) : activePane === 'about' ? (
                <AboutSettingsPane />
              ) : (
                <ShortcutSettingsPane
                  ref={shortcutPane}
                  platform={props.platform}
                  bindings={props.bindings}
                  onBindingChange={props.onBindingChange}
                  onResetAll={props.onResetAll}
                />
              )}
            </ApplicationSettingsPaneTransition>
          </TerminalPreviewScope>
          <PreferenceSaveNotice pane={activePane} />
        </main>
      </OverlaySurfaceMotion>
    </>
  )
}

function noop(): void {}

function trapSettingsFocus(
  event: ReactKeyboardEvent<HTMLElement>,
  dialog: HTMLElement | null
): void {
  if (event.key !== 'Tab' || dialog === null) {
    return
  }

  const focusable = Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button, [href], input, textarea, select, summary, [tabindex]'
    )
  ).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled, input[type="hidden"], input[type="radio"]:not(:checked)') &&
      !element.closest('[hidden], [inert]')
  )
  const first = focusable[0]
  const last = focusable.at(-1)

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last?.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first?.focus()
  }
}
