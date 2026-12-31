import { Fragment, memo, useLayoutEffect, useState, type ReactNode } from 'react'

import { useI18n } from '../../../../presentation/i18n/useI18n'
import { useSelectionIndicatorMotion } from '../../../../presentation/shared/hooks/useSelectionMotion'
import { useProjectDisclosureMotion } from '../motion/useProjectDisclosureMotion'
import type { ProjectWorkbenchViewModel } from '../view-models/ProjectWorkbenchViewModel'
import type { SidebarSession } from '../view-models/SidebarSessions'
import { useWorkspaceArchivePresentation } from '../view-models/useWorkspaceArchivePresentation'
import { ArchiveWorkspaceDialog } from './ArchiveWorkspaceDialog'
import { ProjectSidebarWorkspace } from './ProjectSidebarWorkspace'
import { WorkspaceArchiveMotion } from './WorkspaceArchiveMotion'
import { WorkspaceSessions } from './SidebarSessionList'

interface ArchiveWorkspacePresentation<TWorkbench extends ProjectWorkbenchViewModel> {
  readonly lock: Pick<TWorkbench['gitBranches'][number], 'isLocked' | 'lockReason'> | null
  readonly open: boolean
  readonly workspace: TWorkbench['project']['workspaces'][number]
}

interface ProjectSidebarCardProps<T extends ProjectWorkbenchViewModel> {
  readonly workbench: T
  readonly currentProjectId?: string
  readonly reselection: number
  readonly dragging: boolean
  readonly tasksOpen?: boolean
  readonly sessions: ReadonlyMap<string, readonly SidebarSession[]> | undefined
  readonly header?: (item: T, expanded: boolean, setExpanded: (value: boolean) => void) => ReactNode
  readonly onArchiveBranchWorkspace: (
    workbench: T,
    workspaceId: string,
    lockedWorktreeConfirmation?: { readonly lockReason: string | null }
  ) => void | Promise<void>
  readonly onCheckoutMainBranch: (workbench: T, branchName: string) => void
  readonly onSelectWorkspace: (workbench: T, workspaceId: string) => void
}

function ProjectCard<TWorkbench extends ProjectWorkbenchViewModel>({
  workbench,
  currentProjectId,
  reselection,
  dragging,
  tasksOpen,
  sessions,
  header,
  onArchiveBranchWorkspace,
  onCheckoutMainBranch,
  onSelectWorkspace
}: ProjectSidebarCardProps<TWorkbench>) {
  const { t } = useI18n()
  const { project } = workbench
  const tree = Boolean(header)
  const isCurrentProject = currentProjectId === project.id
  const active = isCurrentProject
    ? project.workspaces.find((item) => item.isCurrent)?.workspaceId
    : undefined
  const selectedSession = active
    ? sessions?.get(active)?.find((item) => item.current)?.key
    : undefined
  const [expanded, setExpanded] = useState(true)
  const [visibility, setVisibility] = useState<ReadonlyMap<string, boolean>>(new Map())
  const visible = (id: string) => visibility.get(id) ?? !tree
  const loaded = !!sessions
  const [selection, setSelection] = useState({ active, selectedSession, tree, reselection, loaded })
  const setSessionsVisible = (id: string, visible: boolean) => {
    setVisibility((previous) =>
      previous.get(id) === visible ? previous : new Map(previous).set(id, visible)
    )
  }
  if (
    selection.active !== active ||
    selection.selectedSession !== selectedSession ||
    selection.loaded !== loaded ||
    selection.tree !== tree ||
    selection.reselection !== reselection
  ) {
    setSelection({ active, selectedSession, tree, reselection, loaded })
    // Neither changing layout nor the first batch of Agent metadata is a navigation.
    if (selection.tree !== tree) setVisibility(new Map())
    const reveal = selectedSession && (!tree || (selection.tree && selection.loaded))
    if (active && (active !== selection.active || reveal)) setExpanded(true)
    if (active && reveal) {
      setSessionsVisible(active, true)
    }
  }
  const open = !tree || expanded
  const disclosureMotionRef = useProjectDisclosureMotion(open)
  const currentWorkspaceId =
    !tasksOpen && active && (!selectedSession || !visible(active)) ? active : null
  const [container, indicator, refreshWorkspaceSelection] = useSelectionIndicatorMotion(
    currentWorkspaceId ?? ''
  )
  const workspaceArchive = useWorkspaceArchivePresentation(project.workspaces)
  useLayoutEffect(refreshWorkspaceSelection, [
    refreshWorkspaceSelection,
    workspaceArchive.rows.length
  ])
  const [archivePresentation, setArchivePresentation] =
    useState<ArchiveWorkspacePresentation<TWorkbench> | null>(null)

  return (
    <section
      ref={disclosureMotionRef}
      className={dragging ? 'project-card project-card--dragging' : 'project-card'}
      data-project-card-id={project.id}
      data-selected={(isCurrentProject && !tasksOpen && !open) || undefined}
      role="group"
      aria-label={t('sidebar.projectGroup', { projectName: project.name })}
    >
      {header?.(workbench, expanded, setExpanded)}
      <div
        className={
          open
            ? 'project-card__disclosure'
            : 'project-card__disclosure project-card__disclosure--collapsed'
        }
        aria-hidden={!open}
        inert={!open || undefined}
      >
        <div className="project-card__disclosure-content">
          <div
            ref={container}
            id={'project-' + project.id + '-workspaces'}
            className="workspace-list"
          >
            {/* A single workspace has no sibling to slide to. Use the active row's own fill. */}
            {currentWorkspaceId && workspaceArchive.rows.length > 1 && (
              <span
                ref={indicator}
                className="selection-motion-indicator workspace-list__selection"
                data-selection-motion-target={currentWorkspaceId}
                aria-hidden="true"
              />
            )}
            {workspaceArchive.rows.map(({ workspace, present }) => {
              const { workspaceId } = workspace
              const archiving = workspaceArchive.pending.has(workspaceId)
              const items = sessions?.get(workspaceId)
              const show = visible(workspaceId)
              return (
                <Fragment key={workspaceId}>
                  <WorkspaceArchiveMotion
                    workspaceId={workspaceId}
                    present={present}
                    archiving={archiving}
                    onExit={workspaceArchive.completeExit}
                    onLayoutChange={refreshWorkspaceSelection}
                  >
                    <ProjectSidebarWorkspace
                      workbench={workbench}
                      workspace={workspace}
                      currentProjectId={currentProjectId}
                      current={present && workspaceId === active && !tasksOpen}
                      highlighted={present && workspaceId === currentWorkspaceId}
                      archiving={archiving || !present}
                      interactive={open && present}
                      sessionsOpen={items?.length ? show : undefined}
                      onToggleSessions={(visible) => setSessionsVisible(workspaceId, visible)}
                      onSelect={() => onSelectWorkspace(workbench, workspaceId)}
                      onCheckout={(branch) => onCheckoutMainBranch(workbench, branch)}
                      onArchive={() => {
                        const lock =
                          workbench.gitWorktrees?.find(
                            (candidate) => candidate.directory === workspace.directory
                          ) ??
                          workbench.gitBranches.find(
                            (candidate) =>
                              candidate.name === workspace.gitBranch &&
                              candidate.worktreeDirectory === workspace.directory
                          ) ??
                          null
                        setArchivePresentation({ lock, open: true, workspace })
                      }}
                    />
                  </WorkspaceArchiveMotion>
                  {present && items?.length ? (
                    <WorkspaceSessions
                      items={items}
                      expanded={show}
                      tasksOpen={tasksOpen}
                      onLayoutChange={refreshWorkspaceSelection}
                    />
                  ) : null}
                </Fragment>
              )
            })}
          </div>
        </div>
      </div>
      {archivePresentation ? (
        <ArchiveWorkspaceDialog
          gitBranch={archivePresentation.workspace.gitBranch}
          open={archivePresentation.open}
          workspaceName={archivePresentation.workspace.displayName}
          isCurrentWorkspace={archivePresentation.workspace.isCurrent && isCurrentProject}
          isLocked={archivePresentation.lock?.isLocked ?? false}
          lockReason={archivePresentation.lock?.lockReason ?? null}
          onCancel={() =>
            setArchivePresentation((current) => (current ? { ...current, open: false } : current))
          }
          onExitComplete={() => {
            setArchivePresentation((current) => (current?.open ? current : null))
          }}
          onConfirm={() => {
            workspaceArchive.archive(archivePresentation.workspace.workspaceId, () =>
              onArchiveBranchWorkspace(
                workbench,
                archivePresentation.workspace.workspaceId,
                archivePresentation.lock?.isLocked
                  ? { lockReason: archivePresentation.lock.lockReason }
                  : undefined
              )
            )
            setArchivePresentation((current) => (current ? { ...current, open: false } : current))
          }}
        />
      ) : null}
    </section>
  )
}

export const ProjectSidebarCard = memo(ProjectCard) as typeof ProjectCard
