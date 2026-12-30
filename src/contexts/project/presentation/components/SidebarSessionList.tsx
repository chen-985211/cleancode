import {
  Activity,
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
  type Ref
} from 'react'
import { useSurfaceMotionPresence } from '../../../../presentation/shared/hooks/useSurfaceMotionPresence'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import { useProjectDisclosureMotion } from '../motion/useProjectDisclosureMotion'
import type { SidebarSession, SidebarSessions } from '../view-models/SidebarSessions'
import type { ProjectWorkbenchViewModel } from '../view-models/ProjectWorkbenchViewModel'
import { SidebarScrollContent } from './SidebarScrollContent'

interface SessionRow {
  item: SidebarSession
  detail?: string
}

interface SessionLinksProps {
  rows: readonly SessionRow[]
  onReselect?: () => void
  tasksOpen?: boolean
}

// Only the active history row anchors the shared workspace hint. In the project
// tree the enclosing workspace already supplies that context.
function SessionButtons({
  rows,
  onReselect,
  tasksOpen,
  activeIndex = -1,
  activate,
  ref,
  ...trigger
}: SessionLinksProps &
  ComponentPropsWithRef<'button'> & {
    activeIndex?: number
    activate?: (key: string) => void
  }) {
  const events = useRef(trigger)
  useLayoutEffect(() => {
    events.current = trigger
  })
  const buttons = useMemo(
    () =>
      rows.map(({ item, detail }) => (
        <button
          key={item.key}
          type="button"
          className="sidebar-session"
          aria-label={detail ? [item.name, detail].join(' · ') : undefined}
          aria-description={item.providerName}
          aria-current={(item.current && !tasksOpen) || undefined}
          onFocus={(event) => {
            activate?.(item.key)
            events.current.onFocus?.(event)
          }}
          onBlur={(event) => events.current.onBlur?.(event)}
          onPointerMove={(event) => {
            if (!event.buttons && event.pointerType !== 'touch') activate?.(item.key)
            events.current.onPointerMove?.(event)
          }}
          onPointerLeave={(event) => {
            // Moving directly to a sibling retargets the open hint. Closing and
            // reopening the same trigger in one pointer event loses the open.
            const next = event.relatedTarget
            if (
              events.current['aria-describedby'] &&
              next instanceof Element &&
              next.closest('.sidebar-session')?.parentElement === event.currentTarget.parentElement
            ) {
              return
            }
            events.current.onPointerLeave?.(event)
          }}
          onPointerDown={(event) => events.current.onPointerDown?.(event)}
          onClick={(event) => {
            events.current.onClick?.(event)
            if (item.current) onReselect?.()
            item.open()
          }}
        >
          {item.icon}
          <span className="sidebar-row-title">
            <span>{item.name}</span>
          </span>
        </button>
      )),
    [activate, rows, onReselect, tasksOpen]
  )

  const target = buttons[activeIndex]
  if (!target) return buttons
  const displayed = buttons.slice()
  displayed[activeIndex] = (
    <button
      {...target.props}
      key={target.key}
      ref={ref}
      aria-describedby={trigger['aria-describedby']}
    />
  )
  return displayed
}

function HistorySessionLinks(props: SessionLinksProps) {
  const [activeKey, activate] = useState<string>()
  const activeIndex = props.rows.findIndex(({ item }) => item.key === activeKey)
  const row = props.rows[activeIndex]
  return (
    <TooltipLabel
      disabled={!!activeKey && !row}
      side="top"
      className="sidebar-session-tip"
      content={row?.detail}
    >
      <SessionButtons {...props} activeIndex={activeIndex} activate={activate} />
    </TooltipLabel>
  )
}

const HistoryLinks = memo(function HistoryLinks({
  history,
  workbenches,
  ...props
}: Omit<SessionLinksProps, 'rows'> & {
  history: readonly SidebarSession[]
  workbenches: readonly ProjectWorkbenchViewModel[]
}) {
  const { t } = useI18n()
  const projects = new Map(workbenches.map((item) => [item.project.id, item.project]))
  const rows: SessionRow[] = []
  for (const item of history) {
    const project = projects.get(item.projectId)
    const workspace = project?.workspaces.find(
      (workspace) => workspace.workspaceId === item.workspaceId
    )
    if (!project || !workspace) continue
    const branch =
      workspace.gitBranch ??
      (workspace.workspaceKind === 'default'
        ? t('sidebar.gitUninitialized')
        : workspace.displayName)
    rows.push({ item, detail: project.name + ' / ' + branch })
  }
  return <HistorySessionLinks {...props} rows={rows} />
})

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
  // A large tree starts folded. Keep the spring container, but defer Agent
  // buttons until first expansion and retain them through any reversal.
  const [visited, setVisited] = useState(expanded)
  if (expanded && !visited) setVisited(true)
  return (
    <div
      ref={disclosure}
      className="workspace-sessions-disclosure"
      aria-hidden={!expanded}
      inert={!expanded || undefined}
    >
      <div className="project-card__disclosure-content">
        <div className="workspace-sessions">
          {visited && items.length > 0 && (
            <SessionButtons rows={items.map((item) => ({ item }))} tasksOpen={tasksOpen} />
          )}
        </div>
      </div>
    </div>
  )
})

export function SidebarSessionList({
  open,
  ref,
  projectPicker,
  onReselect,
  sessions,
  history,
  workbenches,
  tasksOpen,
  onProjects
}: {
  open: boolean
  ref: Ref<HTMLDivElement>
  projectPicker: ReactNode
  onReselect: () => void
  sessions?: SidebarSessions
  history: readonly SidebarSession[]
  workbenches: readonly ProjectWorkbenchViewModel[]
  tasksOpen?: boolean
  onProjects: () => void
}) {
  const { t } = useI18n()
  const presence = useSurfaceMotionPresence(open)
  const [visited, setVisited] = useState(open)
  if (!visited) {
    if (!open) return null
    setVisited(true)
  }
  // Keep just the latest list after its first visit. Hidden activity suspends
  // effects and removes its controls from layout, focus and accessibility.
  return (
    <Activity mode={presence.isPresent ? 'visible' : 'hidden'}>
      <div className="project-sidebar__session-picker" {...presence.surfaceProps}>
        {projectPicker}
      </div>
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
          {history.length > 0 && (
            <HistoryLinks
              history={history}
              workbenches={workbenches}
              tasksOpen={tasksOpen}
              onReselect={onReselect}
            />
          )}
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
    </Activity>
  )
}
