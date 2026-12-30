import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref
} from 'react'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import { usePrefersReducedMotion } from '../../../../presentation/shared/hooks/usePrefersReducedMotion'
import { useProjectSidebarHoverMotion } from '../motion/useProjectSidebarHoverMotion'
import { projectSelection, useProjectStyleMotion } from '../motion/useProjectStyleMotion'
import type { ProjectWorkbenchViewModel } from '../view-models/ProjectWorkbenchViewModel'
import type { SidebarSession, SidebarSessions } from '../view-models/SidebarSessions'
import { useProjectSidebarPreferences } from '../view-models/useProjectSidebarPreferences'
import { useProjectSidebarReorder } from '../view-models/useProjectSidebarReorder'
import { ProjectSidebarCard } from './ProjectSidebarCard'
import { ProjectPicker, ProjectSidebarEntry } from './ProjectSidebarEntry'
import { ProjectSidebarHeader } from './ProjectSidebarHeader'
import { SidebarScrollContent } from './SidebarScrollContent'
import { SidebarSessionList } from './SidebarSessionList'

export interface ProjectSidebarIntent {
  readonly id: number
  readonly projectId: string
  readonly type: 'createBranchWorkspace' | 'revealProject'
}

interface ProjectSidebarShortcutTooltips {
  readonly addProject: string
  readonly createBranchWorkspace: string
}

interface ProjectSidebarProps<TWorkbench extends ProjectWorkbenchViewModel> {
  readonly sessions?: SidebarSessions
  readonly tasksOpen?: boolean
  readonly footer?: ReactNode
  readonly navigation?: ReactNode
  readonly workbenches: readonly TWorkbench[]
  readonly currentWorkbench: TWorkbench | null
  readonly isCollapsed?: boolean
  readonly isDesktopRuntime: boolean
  readonly motionSurfaceRef?: Ref<HTMLDivElement>
  readonly isReorderPending?: boolean
  readonly intent?: ProjectSidebarIntent | null
  readonly shortcutTooltips?: ProjectSidebarShortcutTooltips
  readonly onAddProject: () => void
  readonly onArchiveBranchWorkspace: (
    workbench: TWorkbench,
    workspaceId: string,
    lockedWorktreeConfirmation?: { readonly lockReason: string | null }
  ) => void | Promise<void>
  readonly onCheckoutMainBranch: (workbench: TWorkbench, branchName: string) => void
  readonly onCreateBranchWorkspace: (
    workbench: TWorkbench,
    branchName: string,
    baseBranch: string
  ) => void | Promise<boolean>
  readonly onRemoveProject: (workbench: TWorkbench) => void
  readonly onReorderProject: (workbench: TWorkbench, beforeProjectDirectory: string | null) => void
  readonly onSelectWorkspace: (workbench: TWorkbench, workspaceId: string) => void | Promise<void>
}

export function ProjectSidebar<T extends ProjectWorkbenchViewModel>({
  footer,
  navigation,
  workbenches,
  currentWorkbench,
  isCollapsed = false,
  isDesktopRuntime,
  motionSurfaceRef,
  isReorderPending = false,
  intent,
  shortcutTooltips,
  sessions,
  tasksOpen,
  onAddProject,
  onArchiveBranchWorkspace,
  onCheckoutMainBranch,
  onCreateBranchWorkspace,
  onRemoveProject,
  onReorderProject,
  onSelectWorkspace
}: ProjectSidebarProps<T>) {
  const { t } = useI18n()
  const reducedMotion = usePrefersReducedMotion()
  const [sessionsView, setSessionsView] = useState<{ intentId?: number } | null>(null)
  const projectsOpen = !sessionsView || sessionsView.intentId !== intent?.id
  const setView = useCallback(
    (view: 'projects' | 'sessions') =>
      setSessionsView(view === 'sessions' ? { intentId: intent?.id } : null),
    [intent?.id]
  )
  const [reselection, setReselection] = useState(0)
  const reselectSession = useCallback(() => setReselection((value) => value + 1), [])
  const historyScroll = useRef(0)
  const historyRef = useCallback((list: HTMLDivElement | null) => {
    if (!list) return
    list.scrollTop = historyScroll.current
    return () => {
      historyScroll.current = list.scrollTop
    }
  }, [])
  const intentTarget = useRef<((createWorkspace: boolean) => void) | null>(null)
  const current = currentWorkbench?.project.id
  const prefs = useProjectSidebarPreferences(workbenches, current, sessions)
  const { style, pinned, ordered, recent, history, togglePin } = prefs
  const tree = style === 'tree'
  const active = workbenches.find((item) => item.project.id === current) ?? workbenches[0]
  const {
    panel: projectPanel,
    capture: captureStyle,
    origin: styleOrigin
  } = useProjectStyleMotion(
    projectsOpen && active && !isCollapsed && !reducedMotion ? style : null,
    active?.project.id
  )
  const cards = tree ? ordered : active ? [active] : []
  const projectSwitchRef = useRef<HTMLDivElement>(null)
  const pendingProjectFocus = useRef<string | null>(null)
  const projectListRef = useRef<HTMLDivElement>(null)
  const canReorder = tree && isDesktopRuntime && !isReorderPending && workbenches.length > 1
  const reorder = useProjectSidebarReorder({
    canReorder,
    getProjectList: () => projectListRef.current,
    isReorderPending,
    workbenches: ordered,
    pinnedCount: pinned.length,
    onReorderProject: (item, before) => {
      if (!pinned.includes(item.project.id)) onReorderProject(item, before)
      else
        prefs.movePin(
          item.project.id,
          ordered.find((entry) => entry.project.directory === before)?.project.id
        )
    }
  })
  const { indicatorRef, onPointerMove, onPointerLeave } = useProjectSidebarHoverMotion(
    projectListRef,
    isCollapsed || !projectsOpen || !!reorder.draggingProjectId
  )
  const sessionGroups = useMemo(() => {
    const groups = new Map<string, Map<string, SidebarSession[]>>()
    for (const item of sessions?.items ?? []) {
      const byWorkspace = groups.get(item.projectId) ?? new Map<string, SidebarSession[]>()
      const group = byWorkspace.get(item.workspaceId) ?? []
      group.push(item)
      byWorkspace.set(item.workspaceId, group)
      groups.set(item.projectId, byWorkspace)
    }
    for (const byWorkspace of groups.values()) {
      for (const items of byWorkspace.values()) items.sort((a, b) => a.order - b.order)
    }
    return groups
  }, [sessions?.items])
  const lastReveal = useRef<string | null>(null)
  const selection =
    history.find((item) => item.current)?.key ??
    currentWorkbench?.project.workspaces.find((item) => item.isCurrent)?.workspaceId
  useLayoutEffect(() => {
    if (intent?.id !== undefined) intentTarget.current?.(intent?.type === 'createBranchWorkspace')
  }, [intent?.id, intent?.type])
  useLayoutEffect(() => {
    const requested = pendingProjectFocus.current
    pendingProjectFocus.current = null
    const picker = projectSwitchRef.current
    if (!picker || isCollapsed) return
    const selected = picker.querySelector<HTMLButtonElement>(
      '[data-current] .project-switch__button'
    )
    // The old trigger may have been replaced. Don't take focus back from another surface.
    if (
      requested === current &&
      selected !== document.activeElement &&
      (document.activeElement === document.body || picker.contains(document.activeElement))
    ) {
      selected?.focus({ preventScroll: true })
    }
    if (!selected) return
    // Let the canvas and the sidebar finish committing before reading layout.
    const frame = requestAnimationFrame(() => {
      if (picker.scrollHeight > picker.clientHeight) selected.scrollIntoView?.({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [current, isCollapsed, projectsOpen, style])
  useLayoutEffect(() => {
    if (isCollapsed || !projectsOpen) return
    const list = projectListRef.current
    // Switching views alone must not pull a manually scrolled list back to the selection.
    const key = JSON.stringify([current, selection, style, reselection])
    if (!list || lastReveal.current === key) return
    if (styleOrigin.current) {
      lastReveal.current = key
      return
    }
    const frame = requestAnimationFrame(() => {
      lastReveal.current = key
      projectSelection(list)?.scrollIntoView?.({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [current, selection, isCollapsed, projectsOpen, style, reselection, styleOrigin])

  // A view change only moves the panels. Keep project controls independent
  // from the visible panel so switching does not rebuild the entire tree.
  const selectProject = useCallback(
    (item: T) => {
      const workspace =
        item.project.workspaces.find((space) => space.isCurrent) ?? item.project.workspaces[0]
      if (!workspace) return
      pendingProjectFocus.current = item.project.id
      return onSelectWorkspace(item, workspace.workspaceId)
    },
    [onSelectWorkspace]
  )
  const entryProps = useCallback(
    (item: T, forSessions = false) => ({
      workbench: item,
      current: item === active,
      pinned,
      intentTarget:
        !forSessions && intent?.projectId === item.project.id ? intentTarget : undefined,
      onTogglePin: () => togglePin(item.project.id),
      onCreate: (branch: string, base: string) => onCreateBranchWorkspace(item, branch, base),
      onRemove: () => onRemoveProject(item)
    }),
    [active, pinned, intent?.projectId, togglePin, onCreateBranchWorkspace, onRemoveProject]
  )
  const sessionEntryProps = useCallback((item: T) => entryProps(item, true), [entryProps])
  const { onProjectPointerDown } = reorder
  const createTooltip = shortcutTooltips?.createBranchWorkspace ?? t('sidebar.newBranchWorkspace')
  const renderTreeHeader = useCallback(
    (item: T, expanded: boolean, setExpanded: (value: boolean) => void) => (
      <ProjectSidebarEntry
        {...entryProps(item)}
        tree={{
          expanded,
          setExpanded,
          canReorder,
          onPointerDown: (event) => onProjectPointerDown(event, item),
          tooltip: createTooltip
        }}
      />
    ),
    [entryProps, canReorder, onProjectPointerDown, createTooltip]
  )

  // Each list keeps its own height and scroll position throughout a view change.
  const renderPicker = (view: 'projects' | 'sessions') => {
    const forSessions = view === 'sessions'
    if (!active || (tree && !forSessions)) return null
    const dropdown = forSessions || style === 'dropdown'
    const visible = forSessions ? !projectsOpen : projectsOpen
    return (
      <div
        ref={visible ? projectSwitchRef : undefined}
        className="project-switch"
        role="group"
        aria-label={dropdown ? t('sidebar.switchProject') : t('sidebar.projectTabs')}
      >
        <SidebarScrollContent>
          <ProjectPicker
            active={active}
            dropdown={dropdown}
            entryProps={forSessions ? sessionEntryProps : entryProps}
            ordered={ordered}
            recent={recent}
            onSelect={selectProject}
          />
        </SidebarScrollContent>
      </div>
    )
  }

  return (
    <aside
      id="project-sidebar"
      className="project-sidebar"
      aria-hidden={isCollapsed || undefined}
      aria-label={t('sidebar.label')}
      inert={isCollapsed}
    >
      <div ref={motionSurfaceRef} className="project-sidebar__motion-surface">
        {!isDesktopRuntime && (
          <div className="runtime-warning" role="status">
            {t('sidebar.previewWarning')}
          </div>
        )}
        <ProjectSidebarHeader
          navigation={navigation}
          style={style}
          view={projectsOpen ? 'projects' : 'sessions'}
          onView={setView}
          onStyle={(next) => {
            captureStyle(next)
            prefs.changeStyle(next)
            setView('projects')
          }}
        />
        <div className="project-sidebar__section-header">
          <h2 className="project-sidebar__label">{t('sidebar.projects')}</h2>
          <TooltipLabel content={shortcutTooltips?.addProject ?? t('sidebar.addProject')}>
            <button
              className="project-sidebar__add icon-button icon-button--small"
              type="button"
              aria-label={t('sidebar.addProject')}
              onClick={onAddProject}
              disabled={!isDesktopRuntime}
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20.5 10V9q0-2-2-2H12L9 4H4.5q-2 0-2 2v11q0 2 2 2H11M14 16h8m-4-4v8" />
              </svg>
            </button>
          </TooltipLabel>
        </div>
        <div className="project-sidebar__views" data-reduced-motion={reducedMotion || undefined}>
          <div
            id="sidebar-projects"
            ref={projectPanel}
            className="project-sidebar__projects"
            data-style={style}
            aria-hidden={!projectsOpen || undefined}
            inert={!projectsOpen}
          >
            {renderPicker('projects')}
            <div className="project-sidebar__workspace-area">
              {!tree && active && (
                <h2 className="project-sidebar__label project-sidebar__workspace-label">
                  {t('sidebar.workspaces')}
                </h2>
              )}
              <div
                className={
                  reorder.draggingProjectId ? 'project-list project-list--dragging' : 'project-list'
                }
                ref={projectListRef}
                onPointerMove={onPointerMove}
                onPointerLeave={onPointerLeave}
              >
                <span
                  ref={indicatorRef}
                  className="selection-motion-indicator project-list__hover"
                  aria-hidden="true"
                />
                {reorder.dropIndicatorY !== null && (
                  <div
                    className="project-list__drop-indicator"
                    role="presentation"
                    style={{ top: reorder.dropIndicatorY }}
                  >
                    <span />
                    <span />
                    <span />
                  </div>
                )}
                <SidebarScrollContent>
                  {!cards.length && <div className="sidebar-empty">{t('sidebar.noProjects')}</div>}
                  {cards.map((item) => (
                    <ProjectSidebarCard
                      key={item.project.id}
                      workbench={item}
                      currentProjectId={current}
                      reselection={item.project.id === current ? reselection : 0}
                      dragging={reorder.draggingProjectId === item.project.id}
                      sessions={sessionGroups.get(item.project.id)}
                      tasksOpen={tasksOpen}
                      onArchiveBranchWorkspace={onArchiveBranchWorkspace}
                      onCheckoutMainBranch={onCheckoutMainBranch}
                      onSelectWorkspace={onSelectWorkspace}
                      header={tree ? renderTreeHeader : undefined}
                    />
                  ))}
                </SidebarScrollContent>
              </div>
            </div>
          </div>
          <SidebarSessionList
            open={!projectsOpen}
            ref={historyRef}
            projectPicker={renderPicker('sessions')}
            onReselect={reselectSession}
            sessions={sessions}
            history={history}
            workbenches={workbenches}
            tasksOpen={tasksOpen}
            onProjects={() => setView('projects')}
          />
        </div>
        {sessions?.failed && (
          <div className="sidebar-empty" role="status">
            {t('sidebar.loadSessionsFailed')}
            <button type="button" onClick={sessions.retry}>
              {t('sidebar.retry')}
            </button>
          </div>
        )}
        {footer}
      </div>
    </aside>
  )
}
