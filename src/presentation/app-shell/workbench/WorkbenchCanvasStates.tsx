import type { CSSProperties, Ref } from 'react'

import { WorkspaceExternalOpenControl } from '../../../contexts/project/presentation/components/WorkspaceExternalOpenControl'
import {
  WorkspaceFilesControl,
  type WorkspaceFilesTarget
} from '../../../contexts/project/presentation/components/workspace-files/WorkspaceFilesControl'
import type { WorkspaceFilesPanelLayout } from '../../../contexts/project/presentation/components/workspace-files/WorkspaceFilesPanel'
import { useWorkspaceExternalOpen } from '../../../contexts/project/presentation/view-models/useWorkspaceExternalOpen'
import type { TerminalRuntimeAvailabilitySnapshot } from '../../../contexts/run/application/dto/TerminalRuntimeAvailability'
import type { AppNotificationController } from '../../shared/notifications/appNotifications'
import { useI18n } from '../../i18n/useI18n'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'
import type { InitialWorkbenchLoadPhase } from '../shell/lifecycle/useInitialWorkbenchLoad'
import { WorkbenchIcon } from '../../shared/components/WorkbenchIcons'
import type { WorkbenchCanvasProps } from './workbenchCanvasProps'
import { BlockTemplateSurfaces } from './creation/BlockTemplateSurfaces'
import { CanvasStatusbarGlass } from './CanvasStatusbarGlass'

type CurrentWorkspace = WorkbenchSnapshot['project']['workspaces'][number]

export function CanvasInitialWorkbenchState({
  isDesktopRuntime,
  phase,
  onOpenProject,
  onRetry
}: {
  readonly isDesktopRuntime: boolean
  readonly phase: InitialWorkbenchLoadPhase
  readonly onOpenProject?: () => void
  readonly onRetry?: () => void
}) {
  const { t } = useI18n()

  if (!isDesktopRuntime || phase === 'ready') {
    return <CanvasEmptyState isDesktopRuntime={isDesktopRuntime} onOpenProject={onOpenProject} />
  }

  if (phase === 'loading') {
    const label = t('canvas.restoringProject')

    return (
      <div className="canvas-empty canvas-empty--loading" role="status" aria-label={label}>
        <CanvasLoadingShimmerText>{label}</CanvasLoadingShimmerText>
      </div>
    )
  }

  return (
    <div className="canvas-empty" role="alert" data-tone="danger">
      <div className="canvas-empty__panel">
        <span className="canvas-empty__icon" aria-hidden="true">
          <WorkbenchIcon role="error" size={20} />
        </span>
        <div className="canvas-empty__copy">
          <h2>{t('canvas.restoreFailedTitle')}</h2>
          <p>{t('canvas.restoreFailedDescription')}</p>
        </div>
        <button className="canvas-empty__action" type="button" onClick={onRetry}>
          <WorkbenchIcon role="restart" size={14} />
          {t('canvas.retryRestore')}
        </button>
      </div>
    </div>
  )
}

function CanvasLoadingShimmerText({ children }: { readonly children: string }) {
  const characters = Array.from(children)

  return (
    <p className="canvas-empty__loading-text" aria-hidden="true">
      {characters.map((character, index) => (
        <span
          className="canvas-empty__loading-character"
          key={`${index}-${character}`}
          style={
            {
              '--cc-loading-shimmer-delay': `${Number((index / characters.length).toFixed(3))}s`
            } as CSSProperties
          }
        >
          {character}
        </span>
      ))}
    </p>
  )
}

function CanvasEmptyState({
  isDesktopRuntime,
  onOpenProject
}: {
  readonly isDesktopRuntime: boolean
  readonly onOpenProject?: () => void
}) {
  const { t } = useI18n()

  if (isDesktopRuntime) {
    return (
      <div className="canvas-empty canvas-empty--welcome">
        <div className="canvas-empty__welcome">
          <h1 className="canvas-empty__brand">{t('canvas.emptyBrand')}</h1>
          <button className="canvas-empty__action" type="button" onClick={onOpenProject}>
            <WorkbenchIcon role="open-project" size={14} />
            {t('canvas.openProject')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="canvas-empty">
      <div className="canvas-empty__panel">
        <span className="canvas-empty__icon" aria-hidden="true">
          <WorkbenchIcon role="canvas" size={21} />
        </span>
        <div className="canvas-empty__copy">
          <p>{t('canvas.emptyPreview')}</p>
        </div>
      </div>
    </div>
  )
}

interface CanvasStatusbarProps {
  readonly blockTemplates?: WorkbenchCanvasProps['blockTemplates']
  readonly minimumCanvasWidth?: number
  readonly onFilesPanelLayoutChange?: (layout: WorkspaceFilesPanelLayout | null) => void
  readonly isDesktopRuntime: boolean
  readonly terminalRuntimeAvailability: TerminalRuntimeAvailabilitySnapshot
  readonly initialWorkbenchLoadPhase: InitialWorkbenchLoadPhase
  readonly currentWorkbench: WorkbenchSnapshot | null
  readonly currentWorkspace: CurrentWorkspace | undefined
  readonly fileTarget?: Ref<WorkspaceFilesTarget>
  readonly motionRef?: Ref<HTMLElement>
  readonly quickExecutionRef?: Ref<HTMLDivElement>
  readonly notifications: AppNotificationController
}

export function CanvasStatusbar({
  blockTemplates,
  fileTarget,
  isDesktopRuntime,
  terminalRuntimeAvailability,
  initialWorkbenchLoadPhase,
  currentWorkbench,
  currentWorkspace,
  motionRef,
  quickExecutionRef,
  minimumCanvasWidth,
  onFilesPanelLayoutChange,
  notifications
}: CanvasStatusbarProps) {
  const { t } = useI18n()
  const workspaceExternalOpen = useWorkspaceExternalOpen({
    currentProject: currentWorkbench?.project ?? null,
    currentWorkspace,
    notifications
  })
  const statusLabel = !isDesktopRuntime
    ? t('canvas.statusPreview')
    : initialWorkbenchLoadPhase === 'loading' && !currentWorkbench
      ? null
      : initialWorkbenchLoadPhase === 'error' && !currentWorkbench
        ? t('canvas.statusProjectRestoreFailed')
        : terminalRuntimeAvailability.phase === 'initializing'
          ? t('canvas.statusRuntimeInitializing')
          : terminalRuntimeAvailability.phase === 'unavailable'
            ? t('canvas.statusRuntimeUnavailable')
            : currentWorkbench
              ? null
              : t('canvas.statusWaiting')

  return (
    <>
      <footer ref={motionRef} className="app-shell__statusbar" data-workbench-canvas-obstruction>
        {isDesktopRuntime && currentWorkbench && currentWorkspace ? (
          <WorkspaceExternalOpenControl
            key={`${currentWorkbench.project.id}:${currentWorkspace.workspaceId}`}
            capabilities={workspaceExternalOpen.capabilities}
            isPending={workspaceExternalOpen.isPending}
            onOpen={workspaceExternalOpen.openWorkspace}
          />
        ) : null}
        {statusLabel ? (
          <>
            <span
              className={`status-dot${terminalRuntimeAvailability.phase === 'ready' ? ' status-dot--running' : ''}`}
            />
            <span>{statusLabel}</span>
          </>
        ) : null}
        {isDesktopRuntime &&
          currentWorkbench &&
          currentWorkspace &&
          window.cleancode?.workspaceFiles && (
            <WorkspaceFilesControl
              ref={fileTarget}
              api={window.cleancode.workspaceFiles}
              gitApi={window.cleancode.workspaceGit}
              minimumCanvasWidth={minimumCanvasWidth}
              project={currentWorkbench.project}
              workspace={currentWorkspace}
              onPanelLayoutChange={onFilesPanelLayoutChange}
            />
          )}
        {currentWorkspace ? (
          <span className="status-path">{currentWorkspace.directory}</span>
        ) : null}
        <div ref={quickExecutionRef} className="app-shell__statusbar-quick-execution" />
        <CanvasStatusbarGlass />
      </footer>
      {blockTemplates && (
        <div className="app-shell__favorites" data-workbench-canvas-obstruction>
          <BlockTemplateSurfaces
            actions={blockTemplates}
            currentWorkbench={currentWorkbench}
            isDesktopRuntime={isDesktopRuntime}
          />
        </div>
      )}
    </>
  )
}
