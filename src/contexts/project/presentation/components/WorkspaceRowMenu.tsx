import { ArchiveIcon } from '@phosphor-icons/react/dist/csr/Archive'
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check'
import { GitBranchIcon } from '@phosphor-icons/react/dist/csr/GitBranch'
import type { RefObject } from 'react'

import { useI18n } from '../../../../presentation/i18n/useI18n'
import { SidebarPopover } from './SidebarPopover'

interface WorkspaceRowMenuProps {
  readonly anchor: RefObject<HTMLButtonElement | null>
  readonly open: boolean
  readonly label: string
  readonly compact: boolean
  readonly current: boolean
  readonly workspaceName: string
  readonly projectName: string
  readonly onSelect: () => void
  readonly onClose: () => void
  readonly onToggleSessions?: () => void
  readonly sessionsOpen?: boolean
  readonly onBranches?: () => void
  readonly onArchive?: () => void
}

export function WorkspaceRowMenu({
  anchor,
  open,
  label,
  compact,
  current,
  workspaceName,
  projectName,
  onSelect,
  onClose,
  onToggleSessions,
  sessionsOpen,
  onBranches,
  onArchive
}: WorkspaceRowMenuProps) {
  const { t } = useI18n()
  const scope = projectName + ' / ' + workspaceName
  return (
    <SidebarPopover
      className="workspace-row-menu"
      open={open}
      anchor={anchor}
      align={compact ? 'start' : 'end'}
      label={label}
      onClose={onClose}
    >
      <span className="sidebar-popover__label truncate">
        {compact ? t('sidebar.separateWorkspace') : scope}
      </span>
      <button
        type="button"
        role="menuitem"
        onClick={onSelect}
        aria-label={t('sidebar.openCanvas')}
        aria-description={scope}
        aria-current={current ? 'location' : undefined}
      >
        {compact ? (
          <>
            <GitBranchIcon size={16} aria-hidden="true" />
            <span className="workspace-row-menu__scope">
              <span className="truncate">{workspaceName}</span>
              <span className="truncate">{projectName}</span>
            </span>
            {current && <CheckIcon size={14} aria-hidden="true" />}
          </>
        ) : (
          t('sidebar.openCanvas')
        )}
      </button>
      {!compact && sessionsOpen !== undefined && (
        <button type="button" role="menuitem" onClick={onToggleSessions}>
          {sessionsOpen ? t('sidebar.collapseSessions') : t('sidebar.expandSessions')}
        </button>
      )}
      {onBranches && (
        <button type="button" role="menuitem" onClick={onBranches}>
          {t('sidebar.chooseDefaultBranchTitle')}
        </button>
      )}
      {onArchive && (
        <>
          <div role="separator" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose()
              onArchive()
            }}
          >
            {compact && <ArchiveIcon size={16} aria-hidden="true" />}
            {t('sidebar.archiveWorkspace')}
          </button>
        </>
      )}
    </SidebarPopover>
  )
}
