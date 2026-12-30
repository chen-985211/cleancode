import { memo, type Ref } from 'react'
import { useSurfaceMotionPresence } from '../../../../presentation/shared/hooks/useSurfaceMotionPresence'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import { useProjectDisclosureMotion } from '../motion/useProjectDisclosureMotion'
import type { SidebarSession, SidebarSessions } from '../view-models/SidebarSessions'
import type { ProjectWorkbenchViewModel } from '../view-models/ProjectWorkbenchViewModel'
import { SidebarScrollContent } from './SidebarScrollContent'

function SessionLink({
  item,
  detail,
  onReselect,
  tasksOpen
}: {
  item: SidebarSession
  detail?: string
  onReselect?: () => void
  tasksOpen?: boolean
}) {
  return (
    <TooltipLabel
      side={detail ? 'right' : 'top'}
      content={
        detail ? (
          <>
            {item.name}
            <span className="sidebar-session-tip__scope">{detail}</span>
          </>
        ) : (
          item.name
        )
      }
    >
      <button
        type="button"
        className="sidebar-session"
        aria-label={detail ? [item.name, detail].join(' · ') : undefined}
        aria-description={item.providerName}
        aria-current={(item.current && !tasksOpen) || undefined}
        onClick={() => {
          if (item.current) onReselect?.()
          item.open()
        }}
      >
        {item.icon}
        <span className="truncate">{item.name}</span>
      </button>
    </TooltipLabel>
  )
}

export const WorkspaceSessions = memo(function WorkspaceSessions({
  items,
  expanded,
  tasksOpen,
  onLayoutChange
}: {
  items: readonly SidebarSession[]
  expanded: boolean
  tasksOpen?: boolean
  onLayoutChange: () => void
}) {
  const disclosure = useProjectDisclosureMotion(expanded, onLayoutChange)
  return (
    <div
      ref={disclosure}
      className="workspace-sessions-disclosure"
      aria-hidden={!expanded}
      inert={!expanded || undefined}
    >
      <div className="project-card__disclosure-content">
        <div className="workspace-sessions">
          {items.map((item) => (
            <SessionLink key={item.key} item={item} tasksOpen={tasksOpen} />
          ))}
        </div>
      </div>
    </div>
  )
})

export function SidebarSessionList({
  open,
  ref,
  onReselect,
  sessions,
  history,
  workbenches,
  tasksOpen,
  onProjects
}: {
  open: boolean
  ref: Ref<HTMLDivElement>
  onReselect: () => void
  sessions?: SidebarSessions
  history: readonly SidebarSession[]
  workbenches: readonly ProjectWorkbenchViewModel[]
  tasksOpen?: boolean
  onProjects: () => void
}) {
  const { t } = useI18n()
  const presence = useSurfaceMotionPresence(open)
  if (!presence.isPresent) return null
  const projects = new Map(workbenches.map((item) => [item.project.id, item.project]))
  return (
    <div
      ref={ref}
      {...presence.surfaceProps}
      id="sidebar-sessions"
      className="project-list sidebar-history"
      role="region"
      aria-label={t('sidebar.sessions')}
      aria-busy={sessions?.loading}
    >
      <SidebarScrollContent>
        {history.map((item) => {
          const project = projects.get(item.projectId)
          const workspace = project?.workspaces.find(
            (workspace) => workspace.workspaceId === item.workspaceId
          )
          if (!project || !workspace) return null
          const branch =
            workspace.gitBranch ??
            (workspace.workspaceKind === 'default'
              ? t('sidebar.gitUninitialized')
              : workspace.displayName)
          return (
            <SessionLink
              key={item.key}
              item={item}
              onReselect={onReselect}
              detail={project.name + ' / ' + branch}
              tasksOpen={tasksOpen}
            />
          )
        })}
        {!history.length && !sessions?.loading && !sessions?.failed && (
          <div className="sidebar-empty">
            <span>{t('sidebar.noSessions')}</span>
            <button type="button" onClick={onProjects}>
              {t('sidebar.viewProjects')}
            </button>
          </div>
        )}
      </SidebarScrollContent>
    </div>
  )
}
