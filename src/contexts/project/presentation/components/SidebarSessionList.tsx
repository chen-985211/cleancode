import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import { CaretUpIcon } from '@phosphor-icons/react/dist/csr/CaretUp'
import { useState, type Ref } from 'react'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import type { SidebarSession, SidebarSessions } from '../view-models/SidebarSessions'
import type { ProjectWorkbenchViewModel } from '../view-models/ProjectWorkbenchViewModel'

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
    <TooltipLabel content={item.name}>
      <button
        type="button"
        className="sidebar-session"
        aria-description={item.providerName}
        aria-current={(item.current && !tasksOpen) || undefined}
        onClick={() => {
          if (item.current) onReselect?.()
          item.open()
        }}
      >
        {item.icon}
        <span className="sidebar-session__body">
          <span className="truncate">{item.name}</span>
          {detail && <span className="sidebar-session__detail truncate">{detail}</span>}
        </span>
      </button>
    </TooltipLabel>
  )
}

export function WorkspaceSessions({
  items,
  tasksOpen
}: {
  items: readonly SidebarSession[]
  tasksOpen?: boolean
}) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const limit = 3
  // Recency determines which three sessions are included, not where each row appears.
  const visible = items.slice(0, expanded ? items.length : limit).sort((a, b) => a.order - b.order)
  const Caret = expanded ? CaretUpIcon : CaretDownIcon
  return (
    <div className="workspace-sessions">
      {visible.map((item) => (
        <SessionLink key={item.key} item={item} tasksOpen={tasksOpen} />
      ))}
      {items.length > limit && (
        <button
          type="button"
          className="workspace-sessions__more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <Caret size={12} aria-hidden="true" />
          {expanded
            ? t('sidebar.showLessSessions')
            : t('sidebar.showMoreSessions', { count: items.length - limit })}
        </button>
      )}
    </div>
  )
}

export function SidebarSessionList({
  ref,
  onReselect,
  sessions,
  history,
  workbenches,
  tasksOpen,
  onProjects
}: {
  ref: Ref<HTMLDivElement>
  onReselect: () => void
  sessions?: SidebarSessions
  history: readonly SidebarSession[]
  workbenches: readonly ProjectWorkbenchViewModel[]
  tasksOpen?: boolean
  onProjects: () => void
}) {
  const { t } = useI18n()
  const projects = new Map(workbenches.map((item) => [item.project.id, item.project]))
  return (
    <div
      ref={ref}
      id="sidebar-sessions"
      className="project-list sidebar-history"
      role="region"
      aria-label={t('sidebar.sessions')}
      aria-busy={sessions?.loading}
    >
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
    </div>
  )
}
