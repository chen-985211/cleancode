import { PlugsConnectedIcon } from '@phosphor-icons/react/dist/csr/PlugsConnected'
import { AgentMcpSettingsPane } from '../../../../contexts/agent/presentation/components/AgentMcpSettingsPane'
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise'
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft'
import { BugIcon } from '@phosphor-icons/react/dist/csr/Bug'
import { EraserIcon } from '@phosphor-icons/react/dist/csr/Eraser'
import { GearSixIcon } from '@phosphor-icons/react/dist/csr/GearSix'
import { KeyboardIcon } from '@phosphor-icons/react/dist/csr/Keyboard'
import { RobotIcon } from '@phosphor-icons/react/dist/csr/Robot'
import { SquaresFourIcon } from '@phosphor-icons/react/dist/csr/SquaresFour'
import { GitBranchIcon } from '@phosphor-icons/react/dist/csr/GitBranch'
import { InfoIcon } from '@phosphor-icons/react/dist/csr/Info'
import { TerminalCommandIcon } from '../../../shared/components/TerminalCommandIcon'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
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
import type { UpdateAgentProviderPreferencesCommand } from '../../../../contexts/agent/application/use-cases/UpdateAgentProviderPreferencesUseCase'
import type { AgentProviderPreferencesSnapshot } from '../../../../contexts/agent/domain/aggregates/AgentProviderPreferences'
import type { TerminalWorkflowBuildMode } from './terminalWorkflowBuildPreference'
import type { CanvasNodeFocusMode } from './canvasNodeFocusPreference'
import { CanvasSettingsPane } from './CanvasSettingsPane'
import { NotepadIcon } from '@phosphor-icons/react/dist/csr/Notepad'
import { TodoSettingsPane } from '../../../../contexts/todo/presentation/TodoSettingsPane'
import { ApplicationSettingsPaneTransition } from './ApplicationSettingsPaneTransition'
import { ApplicationDiagnosticsPane } from './ApplicationDiagnosticsPane'
import { AboutSettingsPane } from './AboutSettingsPane'
import type { ApplicationSettingsPane } from './applicationSettingsPaneMotion'
import { useInterruptibleSurfaceFocusRestore } from '../../../shared/hooks/useInterruptibleSurfaceFocusRestore'
import {
  useSelectionFeedbackMotion,
  useSelectionIndicatorMotion
} from '../../../shared/hooks/useSelectionMotion'
import { useToolbarUtilityButtonMotion } from '../../../shared/hooks/useToolbarUtilityButtonMotion'

export type { ApplicationSettingsPane } from './applicationSettingsPaneMotion'

interface ApplicationSettingsRootProps {
  readonly zoomOnBlankClick: boolean
  readonly onZoomOnBlankClickChange: (enabled: boolean) => void
  readonly nodeFocusMode: CanvasNodeFocusMode
  readonly onNodeFocusModeChange: (mode: CanvasNodeFocusMode) => void
  readonly workspaceDefaultsSettings?: ReactNode
  readonly agentProviderPreferences?: AgentProviderPreferencesSnapshot
  readonly agentProviderPreferencesStatus?: 'loading' | 'ready' | 'unavailable'
  readonly bindings: ApplicationShortcutBindings
  readonly defaultAgentProviderId?: string | null
  readonly initialPane?: ApplicationSettingsPane
  readonly isOpen: boolean
  readonly platform: ShortcutPlatform
  readonly onBindingChange: (
    command: ApplicationShortcutCommand,
    binding: ApplicationShortcutBinding | null
  ) => void
  readonly onClose: () => void
  readonly onOpen: () => void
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
  const defaultBindings = getDefaultApplicationShortcutBindings(props.platform)
  const shortcutTooltips = createApplicationShortcutTooltipLabels(props.bindings, props.platform, t)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const backButtonRef = useRef<HTMLButtonElement | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(props.onClose)
  const triggerMotionProps = useToolbarUtilityButtonMotion(triggerRef)
  const { beginFocusRestore, cancelFocusRestore, completeFocusRestore } =
    useInterruptibleSurfaceFocusRestore(dialogRef, triggerRef)
  const [recordingCommand, setRecordingCommand] = useState<ApplicationShortcutCommand | null>(null)
  const [selectedPane, setSelectedPane] = useState<ApplicationSettingsPane | null>(null)
  const activePane = selectedPane ?? props.initialPane ?? 'shortcuts'
  const [paneSelectionContainerRef, paneSelectionIndicatorRef] =
    useSelectionIndicatorMotion(activePane)
  const [captureError, setCaptureError] = useState<
    { readonly command: ApplicationShortcutCommand; readonly message: string } | undefined
  >()

  const closeSettings = useCallback((): void => {
    setRecordingCommand(null)
    setCaptureError(undefined)
    setSelectedPane(null)
    beginFocusRestore()
    onCloseRef.current()
  }, [beginFocusRestore])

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
      <TooltipLabel content={shortcutTooltips.openSettings} side="bottom">
        <button
          ref={triggerRef}
          className="application-settings-trigger toolbar-utility-button"
          type="button"
          aria-controls="application-settings-dialog"
          aria-expanded={props.isOpen}
          aria-haspopup="dialog"
          aria-label={t('settings.open')}
          {...triggerMotionProps}
          onClick={() => {
            cancelFocusRestore()
            setSelectedPane(null)
            props.onOpen()
          }}
        >
          <GearSixIcon size={17} weight="bold" aria-hidden="true" />
        </button>
      </TooltipLabel>
      <OverlaySurfaceMotion
        open={props.isOpen}
        springPreset="fullscreen-right"
        onExitComplete={completeFocusRestore}
        id="application-settings-dialog"
        ref={dialogRef}
        className={`application-settings-surface application-settings-surface--${props.platform} overlay-surface-motion overlay-surface-motion--fullscreen`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="application-settings-title"
        onKeyDown={(event) => trapSettingsFocus(event, dialogRef.current)}
      >
        <header className="application-settings-header">
          <TooltipLabel content={t('settings.back')} side="right">
            <button
              ref={backButtonRef}
              className="application-settings-back"
              type="button"
              aria-label={t('settings.back')}
              onClick={closeSettings}
            >
              <ArrowLeftIcon size={18} weight="bold" aria-hidden="true" />
            </button>
          </TooltipLabel>
          <h1 id="application-settings-title">{t('settings.title')}</h1>
        </header>
        <div className="application-settings-layout">
          <nav
            ref={paneSelectionContainerRef}
            className="application-settings-navigation"
            aria-label={t('settings.navigation')}
          >
            <span
              ref={paneSelectionIndicatorRef}
              className="selection-motion-indicator application-settings-navigation__selection"
              data-selection-motion-target={activePane}
              aria-hidden="true"
            />
            <button
              type="button"
              data-selection-motion-option="shortcuts"
              aria-current={activePane === 'shortcuts' ? 'page' : undefined}
              onClick={() => setSelectedPane('shortcuts')}
            >
              <KeyboardIcon size={17} aria-hidden="true" />
              <span>{t('settings.shortcuts.title')}</span>
            </button>
            <button
              type="button"
              data-selection-motion-option="canvas"
              aria-current={activePane === 'canvas' ? 'page' : undefined}
              onClick={() => setSelectedPane('canvas')}
            >
              <SquaresFourIcon size={17} aria-hidden="true" />
              <span>{t('settings.canvas.title')}</span>
            </button>
            <button
              type="button"
              data-selection-motion-option="workspace"
              aria-current={activePane === 'workspace' ? 'page' : undefined}
              onClick={() => setSelectedPane('workspace')}
            >
              <GitBranchIcon size={17} aria-hidden="true" />
              <span>{t('settings.workspace.title')}</span>
            </button>
            <button
              type="button"
              data-selection-motion-option="todo"
              aria-current={activePane === 'todo' ? 'page' : undefined}
              onClick={() => setSelectedPane('todo')}
            >
              <NotepadIcon size={17} aria-hidden="true" />
              <span>{t('todo.settings')}</span>
            </button>
            <button
              type="button"
              data-selection-motion-option="terminal"
              aria-current={activePane === 'terminal' ? 'page' : undefined}
              onClick={() => setSelectedPane('terminal')}
            >
              <TerminalCommandIcon size={17} aria-hidden="true" />
              <span>{t('settings.terminal.title')}</span>
            </button>
            <button
              type="button"
              data-selection-motion-option="agents"
              aria-current={activePane === 'agents' ? 'page' : undefined}
              onClick={() => setSelectedPane('agents')}
            >
              <RobotIcon size={17} aria-hidden="true" />
              <span>{t('settings.agents.title')}</span>
            </button>
            <button
              type="button"
              data-selection-motion-option="mcp"
              aria-current={activePane === 'mcp' ? 'page' : undefined}
              onClick={() => setSelectedPane('mcp')}
            >
              <PlugsConnectedIcon size={17} aria-hidden="true" />
              <span>{t('settings.mcp.title')}</span>
            </button>
            <button
              type="button"
              data-selection-motion-option="diagnostics"
              aria-current={activePane === 'diagnostics' ? 'page' : undefined}
              onClick={() => setSelectedPane('diagnostics')}
            >
              <BugIcon size={17} aria-hidden="true" />
              <span>{t('settings.diagnostics.title')}</span>
            </button>
            <button
              type="button"
              data-selection-motion-option="about"
              aria-current={activePane === 'about' ? 'page' : undefined}
              onClick={() => setSelectedPane('about')}
            >
              <InfoIcon size={17} aria-hidden="true" />
              <span>{t('settings.about.title')}</span>
            </button>
          </nav>
          <main className="application-settings-content">
            <ApplicationSettingsPaneTransition activePane={activePane}>
              {activePane === 'canvas' ? (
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
              ) : activePane === 'todo' ? (
                <TodoSettingsPane />
              ) : activePane === 'workspace' ? (
                props.workspaceDefaultsSettings
              ) : activePane === 'agents' ? (
                <AgentSettingsPane
                  defaultProviderId={props.defaultAgentProviderId ?? null}
                  preferences={props.agentProviderPreferences}
                  preferencesStatus={props.agentProviderPreferencesStatus}
                  onRefresh={props.onAgentProvidersRefresh ?? noop}
                  onPreferencesChange={props.onAgentProviderPreferencesChange ?? noop}
                />
              ) : activePane === 'mcp' ? (
                <AgentMcpSettingsPane
                  preferences={props.agentProviderPreferences}
                  preferencesStatus={props.agentProviderPreferencesStatus}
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
                  <header className="shortcut-settings-pane__header">
                    <h2>{t('settings.shortcuts.title')}</h2>
                    <button
                      className="shortcut-settings-reset-all"
                      type="button"
                      onClick={() => {
                        setRecordingCommand(null)
                        setCaptureError(undefined)
                        props.onResetAll()
                      }}
                    >
                      <ArrowCounterClockwiseIcon size={14} weight="bold" aria-hidden="true" />
                      {t('settings.shortcuts.resetAll')}
                    </button>
                  </header>
                  <div className="shortcut-settings-list">
                    {applicationShortcutGroups.map((group) => {
                      const groupLabel = t(applicationShortcutGroupMessageKeys[group.id])
                      return (
                        <section
                          className="shortcut-settings-group"
                          role="group"
                          aria-label={groupLabel}
                          key={group.id}
                        >
                          <h3 className="shortcut-settings-group__title">{groupLabel}</h3>
                          {group.commands.map((command) => {
                            const action = t(applicationShortcutCommandMessageKeys[command])
                            const binding = props.bindings[command]
                            const isRecording = recordingCommand === command
                            const error =
                              captureError?.command === command ? captureError.message : undefined
                            const errorId = `application-shortcut-${command}-error`
                            return (
                              <div className="shortcut-settings-row" key={command}>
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
                        </section>
                      )
                    })}
                  </div>
                </div>
              )}
            </ApplicationSettingsPaneTransition>
          </main>
        </div>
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

const applicationShortcutGroupMessageKeys = {
  application: 'settings.shortcuts.group.application',
  workspace: 'settings.shortcuts.group.workspace',
  canvas: 'settings.shortcuts.group.canvas'
} as const

function trapSettingsFocus(
  event: ReactKeyboardEvent<HTMLElement>,
  dialog: HTMLElement | null
): void {
  if (event.key !== 'Tab' || dialog === null) {
    return
  }

  const focusable = Array.from(
    dialog.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled)')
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
