import { useRef, useState } from 'react'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import { useSidebarPopup } from '../view-models/useSidebarPopoverPosition'
import type { ProjectWorkbenchViewModel } from '../view-models/ProjectWorkbenchViewModel'
import { ProjectSidebarIcon } from './ProjectSidebarIcon'
import { BranchSelectorPopover } from './ProjectSidebarBranchSelector'
import { SidebarPopover } from './SidebarPopover'

interface WorkspaceProps {
  readonly workbench: ProjectWorkbenchViewModel
  readonly workspace: ProjectWorkbenchViewModel['project']['workspaces'][number]
  readonly currentProjectId?: string
  readonly current: boolean
  readonly highlighted: boolean
  readonly archiving: boolean
  readonly interactive: boolean
  readonly sessionsOpen?: boolean
  readonly onToggleSessions: (visible: boolean) => void
  readonly onSelect: () => void
  readonly onArchive: () => void
  readonly onCheckout: (branch: string) => void
}

export function ProjectSidebarWorkspace({
  workbench,
  workspace,
  currentProjectId,
  current,
  highlighted,
  archiving,
  interactive,
  sessionsOpen,
  onToggleSessions,
  onSelect,
  onArchive,
  onCheckout
}: WorkspaceProps) {
  const { t } = useI18n()
  const { popup, point, setPopup } = useSidebarPopup<'branches' | 'actions'>()
  const [query, setQuery] = useState('')
  const [owner, setOwner] = useState(currentProjectId)
  const branchTrigger = useRef<HTMLButtonElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const close = () => setPopup(null)
  if (owner !== currentProjectId || (!interactive && popup)) {
    setOwner(currentProjectId)
    close()
  }
  const branchesOpen = popup === 'branches'
  const menuOpen = popup === 'actions'
  const isDefault = workspace.workspaceKind === 'default'
  const hasBranches = isDefault && workbench.gitBranches.length > 0
  const name = hasBranches
    ? (workspace.gitBranch ?? workspace.displayName)
    : isDefault && !workspace.gitBranch
      ? t('sidebar.gitUninitialized')
      : workspace.displayName
  const badge =
    !isDefault && workspace.gitBranch !== workspace.displayName ? workspace.gitBranch : null
  const label = hasBranches
    ? t('sidebar.switchDefaultWorkspace', { branchName: name })
    : [name, isDefault ? t('sidebar.defaultWorkspace') : t('sidebar.separateWorkspace'), badge]
        .filter(Boolean)
        .join(' ')
  const foldLabel = t(sessionsOpen ? 'sidebar.collapseSessions' : 'sidebar.expandSessions')
  const canFold = !archiving && sessionsOpen !== undefined
  const branchIcon = (
    <ProjectSidebarIcon name="branch" className="workspace-row__branch" size={14} />
  )
  const actionLabel = t('sidebar.openWorkspaceMenu', { workspaceName: workspace.displayName })
  const select = () => {
    close()
    onSelect()
  }
  return (
    <>
      <div
        className={[
          'workspace-row',
          highlighted && 'workspace-row--active',
          hasBranches && 'default-branch-selector',
          !isDefault && 'workspace-row--with-actions'
        ]
          .filter(Boolean)
          .join(' ')}
        onContextMenu={(event) => {
          event.preventDefault()
          close()
        }}
      >
        {canFold && (
          <TooltipLabel content={foldLabel}>
            <button
              type="button"
              className="workspace-row__fold"
              aria-expanded={sessionsOpen}
              aria-label={foldLabel + ' · ' + name}
              onClick={() => {
                close()
                onToggleSessions(!sessionsOpen)
              }}
            >
              {branchIcon}
            </button>
          </TooltipLabel>
        )}
        <TooltipLabel content={hasBranches ? name : label}>
          <button
            type="button"
            aria-label={label}
            disabled={archiving}
            className={hasBranches ? 'default-branch-selector__select' : 'workspace-row__select'}
            aria-current={current ? 'page' : undefined}
            aria-keyshortcuts={canFold ? 'ArrowLeft ArrowRight' : undefined}
            onClick={select}
            onKeyDown={(event) => {
              if (canFold && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                event.preventDefault()
                onToggleSessions(event.key === 'ArrowRight')
              }
            }}
          >
            {archiving ? (
              <ProjectSidebarIcon name="archive" size={14} />
            ) : canFold ? null : (
              branchIcon
            )}
            <span className="workspace-row__name sidebar-row-title">
              <span>{name}</span>
            </span>
            {badge && (
              <span className="workspace-row__metadata">
                <span className="badge badge--git sidebar-row-title">
                  <span>{badge}</span>
                </span>
              </span>
            )}
          </button>
        </TooltipLabel>
        {hasBranches && (
          <TooltipLabel content={t('sidebar.chooseDefaultBranchTitle')}>
            <button
              type="button"
              ref={branchTrigger}
              className="default-branch-selector__toggle"
              aria-label={t('sidebar.chooseDefaultBranch', { branchName: name })}
              aria-expanded={branchesOpen}
              aria-haspopup="dialog"
              onClick={(event) => {
                if (branchesOpen) return close()
                setQuery('')
                setPopup('branches', event)
              }}
            >
              <ProjectSidebarIcon name="down" size={13} />
            </button>
          </TooltipLabel>
        )}
        {!isDefault && !archiving && (
          <TooltipLabel content={t('sidebar.more')}>
            <button
              type="button"
              ref={more}
              className="workspace-row__menu-button"
              aria-label={actionLabel}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onKeyDown={(event) => {
                if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
                  event.preventDefault()
                  setPopup('actions')
                }
              }}
              onClick={(event) => (menuOpen ? close() : setPopup('actions', event))}
            >
              <ProjectSidebarIcon name="more" size={15} />
            </button>
          </TooltipLabel>
        )}
      </div>
      {hasBranches && (
        <BranchSelectorPopover
          open={branchesOpen}
          anchorRef={branchTrigger}
          point={point}
          onClose={close}
          branches={workbench.gitBranches}
          searchQuery={query}
          onSearchQueryChange={setQuery}
          onChooseBranch={(branch) => {
            close()
            if (branch.isMainWorkspaceBranch) select()
            else if (branch.isSelectableInMainWorkspace) onCheckout(branch.name)
          }}
        />
      )}
      {!isDefault && (
        <SidebarPopover
          className="workspace-row-menu"
          open={menuOpen && !archiving}
          anchor={more}
          point={point}
          label={actionLabel}
          onClose={close}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              close()
              onArchive()
            }}
          >
            <ProjectSidebarIcon name="archive" />
            {t('sidebar.archiveWorkspace')}
          </button>
        </SidebarPopover>
      )}
      {!isDefault && workspace.gitBranch && (
        <span className="workspace-git-branch sr-only">{workspace.gitBranch}</span>
      )}
    </>
  )
}
