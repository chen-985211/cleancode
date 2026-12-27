import { NotificationSettingsPane } from './NotificationSettingsPane'
import { matchSearch } from './settingsSearchIndex'
import { useSettingsSearchTarget } from './useSettingsSearchTarget'
import { ShortcutFilters, type ShortcutFilter } from './ShortcutFilters'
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
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise'
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft'
import { EraserIcon } from '@phosphor-icons/react/dist/csr/Eraser'
import { GearSixIcon } from '@phosphor-icons/react/dist/csr/GearSix'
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

import {
  applicationShortcutBindingsEqual,
  applicationShortcutGroups,
  getDefaultApplicationShortcutBindings,
  findShortcutConflict,
  formatShortcutBinding,
  normalizeShortcutBinding,
  type ApplicationShortcutBinding,
  type ApplicationShortcutBindings,
  type ApplicationShortcutCommand,
  type ShortcutPlatform
} from '../shortcuts/applicationShortcuts'
import {
  applicationShortcutCommandMessageKeys,
  createApplicationShortcutTooltipLabels
} from '../shortcuts/applicationShortcutTooltips'
import { useI18n } from '../../../i18n/useI18n'
import { OverlaySurfaceMotion } from '../../shell/AppShellSurfaceMotion'
import { TooltipLabel } from '../../../shared/components/Tooltip'
import type { TerminalScrollbackRows } from '../../../../contexts/run/application/dto/TerminalRuntimeSettings'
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
import { useSelectionFeedbackMotion } from '../../../shared/hooks/useSelectionMotion'
import { useToolbarUtilityButtonMotion } from '../../../shared/hooks/useToolbarUtilityButtonMotion'

export type { ApplicationSettingsPane } from './applicationSettingsPaneMotion'

const defaultShortcutFilter: ShortcutFilter = { group: 'all', changedOnly: false, query: '' }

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
  const defaultBindings = getDefaultApplicationShortcutBindings(props.platform)
  const shortcutTooltips = createApplicationShortcutTooltipLabels(props.bindings, props.platform, t)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const backButtonRef = useRef<HTMLButtonElement | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(props.onClose)
  const triggerMotionProps = useToolbarUtilityButtonMotion(triggerRef)
  const { beginFocusRestore, cancelFocusRestore, completeFocusRestore } =
    useInterruptibleSurfaceFocusRestore(dialogRef, props.restoreFocusRef ?? triggerRef)
  const [recordingCommand, setRecordingCommand] = useState<ApplicationShortcutCommand | null>(null)
  const [selectedPane, setSelectedPane] = useState<ApplicationSettingsPane | null>(null)
  const activePane = selectedPane ?? props.initialPane ?? 'general'

  const { content, setDestination } = useSettingsSearchTarget(props.isOpen)
  const [filter, setFilter] = useState(defaultShortcutFilter)
  const { changedOnly, query } = filter
  const matchesText = matchSearch(typeof query === 'string' ? query : '')
  const groups = applicationShortcutGroups
    .filter((group) => filter.group === 'all' || filter.group === group.id)
    .map((group) => ({
      ...group,
      commands: group.commands.filter((command) => {
        const binding = props.bindings[command]
        if (changedOnly && applicationShortcutBindingsEqual(binding, defaultBindings[command]))
          return false
        if (!query) return true
        return typeof query === 'string'
          ? matchesText(t(applicationShortcutCommandMessageKeys[command]))
          : applicationShortcutBindingsEqual(query, binding)
      })
    }))
    .filter((group) => group.commands.length)

  const [captureError, setCaptureError] = useState<
    { readonly command: ApplicationShortcutCommand; readonly message: string } | undefined
  >()

  function stopRecording() {
    setRecordingCommand(null)
    setCaptureError(undefined)
  }
  function selectPane(next: ApplicationSettingsPane) {
    setSelectedPane(next)
    stopRecording()
    setFilter(defaultShortcutFilter)
  }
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
    setRecordingCommand(null)
    setCaptureError(undefined)
    beginFocusRestore()
    setFilter(defaultShortcutFilter)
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
      <TooltipLabel content={shortcutTooltips.openSettings} side="top">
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
          <GearSixIcon className="toolbar-utility-button" size={18} aria-hidden="true" />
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
            stopRecording()
          }}
          onChoose={(target) => {
            selectPane(target.pane)
            setDestination(target)
          }}
          onSelect={(next) => {
            if (next === activePane) return
            setDestination(null)
            selectPane(next)
          }}
        />
        <main ref={content} className="application-settings-content">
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
              <div className="shortcut-settings-pane">
                <ShortcutFilters
                  resetAll={() => {
                    stopRecording()
                    props.onResetAll()
                  }}
                  filter={filter}
                  change={setFilter}
                  platform={props.platform}
                  stopRecording={stopRecording}
                />
                {!groups.length && <p role="status">{t('settings.noKeys')}</p>}
                <div className="shortcut-settings-list">
                  {groups.map((group) => {
                    const groupLabel = t(`settings.shortcuts.group.${group.id}`)
                    return (
                      <section
                        className="shortcut-settings-group"
                        role="group"
                        aria-label={groupLabel}
                        key={group.id}
                      >
                        <h3 className="shortcut-settings-group__title">{groupLabel}</h3>
                        <div className="settings-group-surface">
                          {group.commands.map((command) => {
                            const action = t(applicationShortcutCommandMessageKeys[command])
                            const binding = props.bindings[command]
                            const isRecording = recordingCommand === command
                            const error =
                              captureError?.command === command ? captureError.message : undefined
                            const errorId = `application-shortcut-${command}-error`
                            return (
                              <div
                                className="shortcut-settings-row"
                                data-setting={applicationShortcutCommandMessageKeys[command]}
                                key={command}
                              >
                                <div className="shortcut-settings-row__label">{action}</div>
                                <div className="shortcut-settings-row__controls">
                                  <ShortcutRecorder
                                    describedBy={error ? errorId : undefined}
                                    label={t('settings.shortcuts.edit', { action })}
                                    selected={isRecording}
                                    onClick={() => {
                                      setRecordingCommand(command)
                                      setCaptureError(undefined)
                                    }}
                                    onKeyDown={(event) => captureShortcut(event, command)}
                                  >
                                    {isRecording ? (
                                      <span className="shortcut-recorder__prompt">
                                        {t('settings.shortcuts.recording')}
                                      </span>
                                    ) : binding === null ? (
                                      <span className="shortcut-recorder__empty">
                                        {t('settings.shortcuts.unassigned')}
                                      </span>
                                    ) : (
                                      formatShortcutBinding(binding, props.platform).map(
                                        (label) => <kbd key={label}>{label}</kbd>
                                      )
                                    )}
                                  </ShortcutRecorder>
                                  <TooltipLabel content={t('settings.shortcuts.clear', { action })}>
                                    <button
                                      className="shortcut-row-action"
                                      type="button"
                                      aria-label={t('settings.shortcuts.clear', { action })}
                                      disabled={binding === null}
                                      onClick={() => {
                                        props.onBindingChange(command, null)
                                        setRecordingCommand(null)
                                        setCaptureError(undefined)
                                      }}
                                    >
                                      <EraserIcon size={15} weight="bold" aria-hidden="true" />
                                    </button>
                                  </TooltipLabel>
                                  <TooltipLabel content={t('settings.shortcuts.reset', { action })}>
                                    <button
                                      className="shortcut-row-action"
                                      type="button"
                                      aria-label={t('settings.shortcuts.reset', { action })}
                                      disabled={applicationShortcutBindingsEqual(
                                        binding,
                                        defaultBindings[command]
                                      )}
                                      onClick={() => {
                                        props.onBindingChange(command, defaultBindings[command])
                                        setRecordingCommand(null)
                                        setCaptureError(undefined)
                                      }}
                                    >
                                      <ArrowCounterClockwiseIcon
                                        size={15}
                                        weight="bold"
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </TooltipLabel>
                                </div>
                                {error ? (
                                  <p
                                    id={errorId}
                                    className="shortcut-settings-row__error"
                                    role="alert"
                                  >
                                    {error}
                                  </p>
                                ) : isRecording ? (
                                  <p className="shortcut-settings-row__hint">
                                    {t('settings.shortcuts.captureHint')}
                                  </p>
                                ) : null}
                              </div>
                            )
                          })}
                        </div>
                      </section>
                    )
                  })}
                </div>
              </div>
            )}
          </ApplicationSettingsPaneTransition>
          <PreferenceSaveNotice pane={activePane} />
        </main>
      </OverlaySurfaceMotion>
    </>
  )

  function captureShortcut(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    command: ApplicationShortcutCommand
  ): void {
    if (recordingCommand !== command) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') {
      setRecordingCommand(null)
      setCaptureError(undefined)
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      props.onBindingChange(command, null)
      setRecordingCommand(null)
      setCaptureError(undefined)
      return
    }

    const binding = normalizeShortcutBinding(event.nativeEvent, props.platform)
    if (binding === null) {
      setCaptureError({ command, message: t('settings.shortcuts.invalid') })
      return
    }

    const conflict = findShortcutConflict(props.bindings, command, binding)
    if (conflict !== null) {
      setCaptureError({
        command,
        message: t('settings.shortcuts.conflict', {
          action: t(applicationShortcutCommandMessageKeys[conflict])
        })
      })
      return
    }

    props.onBindingChange(command, binding)
    setRecordingCommand(null)
    setCaptureError(undefined)
  }
}

function ShortcutRecorder({
  children,
  describedBy,
  label,
  onClick,
  onKeyDown,
  selected
}: {
  readonly children: ReactNode
  readonly describedBy?: string
  readonly label: string
  readonly onClick: () => void
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void
  readonly selected: boolean
}) {
  const selectionMotionRef = useSelectionFeedbackMotion(selected)

  return (
    <button
      ref={selectionMotionRef}
      className="shortcut-recorder"
      type="button"
      aria-describedby={describedBy}
      aria-label={label}
      aria-pressed={selected}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {children}
    </button>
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
