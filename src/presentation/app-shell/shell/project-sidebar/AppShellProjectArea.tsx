import { useCallback, useRef, useState, type ComponentProps } from 'react'
import CheckmarkSquare02Icon from '@hugeicons/core-free-icons/CheckmarkSquare02Icon'
import { HugeiconsIcon } from '@hugeicons/react'
import { AppShellSidebar } from './AppShellSidebar'
import { IssueMenuSelect } from '../../../../contexts/project/presentation/components/IssueMenuSelect'
import { ProjectIssuesPanel } from '../../../../contexts/project/presentation/components/ProjectIssuesPanel'
import type { StartIssueWorkspaceCommand } from '../../../../contexts/project/application/dto/ProjectIssues'
import type { WorkbenchSnapshot } from '../../types/workbenchSnapshot'
import type { ProjectSnapshot } from '../../../../contexts/project/application/dto/ProjectSnapshot'
import { useI18n } from '../../../i18n/useI18n'
import { useInterruptibleSurfaceFocusRestore } from '../../../shared/hooks/useInterruptibleSurfaceFocusRestore'
import { TaskSurface } from './TaskSurface'
import { useSidebarSessions } from './useSidebarSessions'
import type { AgentActivityNavigationTarget } from '../../types/agentActivityNavigation'

export function AppShellProjectArea({
  selectedAgentId = null,
  onAgentActivityNavigate,
  onReturnToCanvas,
  onCreateIssueWorkspace,
  onProjectChanged,
  ...props
}: ComponentProps<typeof AppShellSidebar> & {
  readonly selectedAgentId?: string | null
  readonly onAgentActivityNavigate?: (target: AgentActivityNavigationTarget) => void
  readonly onReturnToCanvas?: () => void
  readonly onCreateIssueWorkspace: (
    workbench: WorkbenchSnapshot,
    command: StartIssueWorkspaceCommand
  ) => Promise<boolean>
  readonly onProjectChanged: (project: ProjectSnapshot) => void
}) {
  const { t } = useI18n()
  const [taskProjectId, setTaskProjectId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const focus = useInterruptibleSurfaceFocusRestore(surfaceRef, triggerRef)
  const { cancelFocusRestore } = focus
  const leaveTasks = useCallback(() => {
    cancelFocusRestore()
    setOpen(false)
  }, [cancelFocusRestore, setOpen])
  const openSession = useCallback(
    (target: AgentActivityNavigationTarget) => {
      leaveTasks()
      onAgentActivityNavigate?.(target)
    },
    [leaveTasks, onAgentActivityNavigate]
  )
  const sessions = useSidebarSessions(
    props.workbenches,
    props.currentWorkbench,
    selectedAgentId,
    openSession
  )
  const selected =
    props.workbenches.find((item) => item.project.id === taskProjectId) ??
    props.currentWorkbench ??
    props.workbenches[0]
  const workbench =
    selected?.project.id === props.currentWorkbench?.project.id ? props.currentWorkbench : selected
  const close = () => {
    focus.beginFocusRestore()
    setOpen(false)
  }
  return (
    <div
      className="task-navigation-owner"
      data-shortcut-capture={open ? '' : undefined}
      data-shortcut-allow={open ? 'toggleSidebar' : undefined}
    >
      <AppShellSidebar
        {...props}
        sessions={sessions}
        tasksOpen={open}
        onSelectWorkspace={(item, id) => {
          leaveTasks()
          if (
            props.currentWorkbench?.project.id === item.project.id &&
            props.currentWorkbench.graph.workspaceId === id
          ) {
            onReturnToCanvas?.()
          }
          props.onSelectWorkspace(item, id)
        }}
        navigation={
          props.isDesktopRuntime ? (
            <button
              ref={triggerRef}
              type="button"
              className="project-sidebar__task-navigation"
              aria-expanded={open}
              aria-controls="project-issues-panel"
              disabled={!workbench}
              onClick={() => {
                if (open) {
                  close()
                  return
                }
                focus.cancelFocusRestore()
                if (workbench) setTaskProjectId(workbench.project.id)
                setOpen(true)
              }}
            >
              <HugeiconsIcon
                icon={CheckmarkSquare02Icon}
                size={14}
                absoluteStrokeWidth
                strokeWidth={1.25}
                aria-hidden="true"
              />
              <span>{t('tasks.title')}</span>
            </button>
          ) : undefined
        }
      />
      <TaskSurface
        open={open && !!workbench && taskProjectId !== null}
        surfaceRef={surfaceRef}
        sidebarMotionRef={props.motion.taskAreaRef}
        onExitComplete={focus.completeFocusRestore}
      >
        {workbench && taskProjectId !== null ? (
          <ProjectIssuesPanel
            project={workbench.project}
            title={t('tasks.title')}
            projectSelector={
              <IssueMenuSelect
                active={open}
                label={t('tasks.project')}
                value={workbench.project.id}
                options={props.workbenches.map((item) => ({
                  value: item.project.id,
                  label: item.project.name
                }))}
                onChange={setTaskProjectId}
              />
            }
            open={open}
            onClose={close}
            onWorkspaceStarted={() => {
              focus.cancelFocusRestore()
              setOpen(false)
            }}
            onStart={(command) => onCreateIssueWorkspace(workbench, command)}
            onOpenWorkspace={(id) => {
              focus.cancelFocusRestore()
              props.onSelectWorkspace(workbench, id)
              setOpen(false)
            }}
            onProjectChanged={onProjectChanged}
          />
        ) : null}
      </TaskSurface>
    </div>
  )
}
