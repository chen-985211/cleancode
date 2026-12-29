import { ArchiveIcon } from '@phosphor-icons/react/dist/csr/Archive'
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import { useOutsidePointerDismiss } from '../../../../presentation/shared/hooks/useOutsidePointerDismiss'
import type { ProjectWorkbenchViewModel } from '../view-models/ProjectWorkbenchViewModel'
import { BranchSelectorPopover } from './ProjectSidebarBranchSelector'
import { WorkspaceRowMenu } from './WorkspaceRowMenu'

interface WorkspaceProps {
  readonly workbench: ProjectWorkbenchViewModel
  readonly workspace: ProjectWorkbenchViewModel['project']['workspaces'][number]
  readonly currentProjectId?: string
  readonly current: boolean
  readonly highlighted: boolean
  readonly archiving: boolean
  readonly interactive: boolean
  readonly tree: boolean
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
  tree,
  sessionsOpen,
  onToggleSessions,
  onSelect,
  onArchive,
  onCheckout
}: WorkspaceProps) {
  const { t } = useI18n()
  const [popup, setPopup] = useState<'branches' | 'actions' | null>(null)
  const [query, setQuery] = useState('')
  const [owner, setOwner] = useState(currentProjectId)
  const branchRoot = useRef<HTMLDivElement>(null)
  const branchPopover = useRef<HTMLDivElement>(null)
  const branchTrigger = useRef<HTMLButtonElement>(null)
  const link = useRef<HTMLButtonElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => {
    setPopup(null)
    setQuery('')
  }, [])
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
  const actionLabel = t('sidebar.openWorkspaceMenu', { workspaceName: workspace.displayName })
  const dismissBranches = useCallback(() => {
    close()
    branchTrigger.current?.focus({ preventScroll: true })
  }, [close])

  useOutsidePointerDismiss({
    active: branchesOpen,
    isInside: (target) =>
      Boolean(branchRoot.current?.contains(target) || branchPopover.current?.contains(target)),
    onDismiss: dismissBranches,
    pointerPolicy: 'consume'
  })
  useEffect(() => {
    if (!branchesOpen) return
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      dismissBranches()
    }
    document.addEventListener('keydown', cancel)
    return () => document.removeEventListener('keydown', cancel)
  }, [branchesOpen, dismissBranches])

  const select = () => {
    close()
    onToggleSessions(true)
    onSelect()
  }
  return (
    <>
      <div
        ref={branchRoot}
        className={[
          'workspace-row',
          highlighted && 'workspace-row--active',
          hasBranches && 'default-branch-selector',
          !isDefault && 'workspace-row--with-actions'
        ]
          .filter(Boolean)
          .join(' ')}
        onContextMenu={(event) => {
          if (!tree || archiving) return
          event.preventDefault()
          setPopup('actions')
        }}
      >
        <TooltipLabel content={hasBranches ? name : label}>
          <button
            ref={link}
            type="button"
            aria-label={label}
            disabled={archiving}
            className={hasBranches ? 'default-branch-selector__select' : 'workspace-row__select'}
            aria-current={current ? 'page' : undefined}
            aria-keyshortcuts={tree ? 'Shift+F10 ArrowLeft ArrowRight' : undefined}
            onClick={select}
            onKeyDown={(event) => {
              if (!tree) return
              if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
                event.preventDefault()
                setPopup('actions')
              } else if (
                sessionsOpen !== undefined &&
                ['ArrowLeft', 'ArrowRight'].includes(event.key)
              ) {
                event.preventDefault()
                onToggleSessions(event.key === 'ArrowRight')
              }
            }}
          >
            {archiving && <ArchiveIcon size={14} aria-hidden="true" />}
            <span className="workspace-row__name truncate">{name}</span>
            {badge && (
              <span className="workspace-row__metadata">
                <span className="badge badge--git">{badge}</span>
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
              onClick={() => (branchesOpen ? close() : setPopup('branches'))}
            >
              <CaretDownIcon size={13} weight="bold" aria-hidden="true" />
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
              onClick={() => (menuOpen ? close() : setPopup('actions'))}
            >
              <DotsThreeIcon size={15} weight="bold" aria-hidden="true" />
            </button>
          </TooltipLabel>
        )}
      </div>
      {hasBranches && (
        <BranchSelectorPopover
          open={branchesOpen}
          anchorRef={branchRoot}
          branches={workbench.gitBranches}
          popoverRef={branchPopover}
          searchQuery={query}
          onSearchQueryChange={setQuery}
          onChooseBranch={(branch) => {
            close()
            if (branch.isMainWorkspaceBranch) select()
            else if (branch.isSelectableInMainWorkspace) onCheckout(branch.name)
          }}
        />
      )}
      {(tree || !isDefault) && (
        <WorkspaceRowMenu
          open={menuOpen}
          anchor={isDefault ? link : more}
          label={actionLabel}
          compact={!tree}
          current={current}
          projectName={workbench.project.name}
          workspaceName={name}
          onClose={close}
          onSelect={select}
          sessionsOpen={sessionsOpen}
          onToggleSessions={() => {
            close()
            onToggleSessions(!sessionsOpen)
            link.current?.focus()
          }}
          onBranches={hasBranches ? () => setPopup('branches') : undefined}
          onArchive={isDefault ? undefined : onArchive}
        />
      )}
      {!isDefault && workspace.gitBranch && (
        <span className="workspace-git-branch sr-only">{workspace.gitBranch}</span>
      )}
    </>
  )
}
