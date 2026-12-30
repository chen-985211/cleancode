import type { RefObject } from 'react'

import type { GitBranchNavigationItemSnapshot } from '../../application/dto/GitBranchNavigationSnapshot'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import type { SidebarPoint } from '../view-models/useSidebarPopoverPosition'
import { SidebarPopover } from './SidebarPopover'
import { ProjectSidebarIcon } from './ProjectSidebarIcon'

type GitBranchNavigationItem = GitBranchNavigationItemSnapshot

interface BranchSelectorPopoverProps {
  readonly anchorRef: RefObject<HTMLElement | null>
  readonly branches: readonly GitBranchNavigationItem[]
  readonly open: boolean
  readonly point?: SidebarPoint
  readonly onClose: () => void
  readonly searchQuery: string
  readonly onSearchQueryChange: (query: string) => void
  readonly onChooseBranch: (branch: GitBranchNavigationItem) => void
}

export function BranchSelectorPopover({
  anchorRef,
  branches,
  open,
  point,
  onClose,
  searchQuery,
  onSearchQueryChange,
  onChooseBranch
}: BranchSelectorPopoverProps) {
  const { t } = useI18n()
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase()
  const visibleBranches = normalizedQuery
    ? branches.filter((branch) => branch.name.toLocaleLowerCase().includes(normalizedQuery))
    : branches
  const orderedVisibleBranches = orderBranchSelectorItems(visibleBranches)

  return (
    <SidebarPopover
      className="branch-selector-popover"
      open={open}
      anchor={anchorRef}
      point={point}
      onClose={onClose}
      searchable
      label={t('branchSelector.dialog')}
    >
      <label className="sidebar-popover__search">
        <ProjectSidebarIcon name="search" size={15} />
        <input
          type="search"
          aria-label={t('branchSelector.search')}
          autoComplete="off"
          spellCheck={false}
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.target.value)}
          placeholder={t('branchSelector.search')}
        />
      </label>
      <div className="sidebar-popover__label">{t('branchSelector.branches')}</div>
      <div className="sidebar-popover__results">
        {orderedVisibleBranches.map((branch) => {
          const isWorktreeBranch = Boolean(
            branch.worktreeDirectory && !branch.isMainWorkspaceBranch
          )
          const isDisabled = !branch.isSelectableInMainWorkspace && !branch.isMainWorkspaceBranch

          return (
            <button
              className="branch-selector-option"
              aria-current={branch.isMainWorkspaceBranch || undefined}
              key={branch.name}
              type="button"
              disabled={isDisabled}
              onClick={() => onChooseBranch(branch)}
            >
              <ProjectSidebarIcon name="branch" size={15} />
              <span className="branch-selector-option__content">
                <span className="truncate">{branch.name}</span>
                {isWorktreeBranch ? (
                  <span className="branch-selector-option__meta">
                    {t('branchSelector.worktree')}
                  </span>
                ) : null}
              </span>
              {branch.isMainWorkspaceBranch ? <ProjectSidebarIcon name="check" size={17} /> : null}
            </button>
          )
        })}
        {visibleBranches.length === 0 ? (
          <div className="branch-selector-empty" role="status">
            {t('branchSelector.empty')}
          </div>
        ) : null}
      </div>
      <button className="branch-selector-create" type="button" disabled>
        <ProjectSidebarIcon name="add" />
        {t('branchSelector.create')}
      </button>
    </SidebarPopover>
  )
}

function orderBranchSelectorItems(
  branches: readonly GitBranchNavigationItem[]
): GitBranchNavigationItem[] {
  return [...branches].sort(
    (leftBranch, rightBranch) =>
      getBranchSelectorPriority(leftBranch) - getBranchSelectorPriority(rightBranch)
  )
}

function getBranchSelectorPriority(branch: GitBranchNavigationItem): number {
  if (branch.name === 'main') {
    return 0
  }

  if (branch.isMainWorkspaceBranch) {
    return 1
  }

  return 2
}
