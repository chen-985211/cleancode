import { useMemo, useState } from 'react'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import type {
  WorkspaceGitChange,
  WorkspaceGitComparison,
  WorkspaceGitSelection
} from '../../../application/dto/WorkspaceGit'
import { WorkspaceFileIcon } from './WorkspaceFileIcon'
import { WorkspaceFileName } from './WorkspaceFileName'
import type { WorkspaceFileLayout } from './WorkspaceFileLayoutToggle'
import { WorkspacePathEntries } from './WorkspacePathEntries'

const statusMessages = {
  M: 'workspaceGit.modified',
  A: 'workspaceGit.added',
  D: 'workspaceGit.deleted',
  R: 'workspaceGit.renamed',
  C: 'workspaceGit.copied',
  T: 'workspaceGit.typeChanged',
  U: 'workspaceGit.conflict',
  '?': 'workspaceGit.untracked'
} as const

export function WorkspaceGitFiles({
  changes,
  comparison,
  selected,
  onSelect,
  layout
}: {
  readonly changes: readonly WorkspaceGitChange[]
  readonly comparison: WorkspaceGitComparison
  readonly selected: WorkspaceGitSelection | null
  readonly onSelect: (selection: WorkspaceGitSelection) => void
  readonly layout: WorkspaceFileLayout
}) {
  const { t } = useI18n()
  const [limit, setLimit] = useState(150)
  const entries = useMemo(() => changes.slice(0, limit), [changes, limit])
  const sameComparison =
    typeof comparison === 'object'
      ? typeof selected?.comparison === 'object' && comparison.commit === selected.comparison.commit
      : comparison === selected?.comparison
  return (
    <>
      <WorkspacePathEntries
        entries={entries}
        layout={layout}
        renderFile={(change) => {
          const status = t(statusMessages[change.status])
          return (
            <button
              className="workspace-file-row workspace-git__file"
              type="button"
              title={change.path}
              aria-current={(sameComparison && selected?.change.path === change.path) || undefined}
              aria-label={t('workspaceGit.fileStatus', { path: change.path, status })}
              onClick={() => onSelect({ comparison, change })}
            >
              <WorkspaceFileIcon path={change.path} />
              <WorkspaceFileName path={change.path} showDirectory={layout === 'list'} />
              <span
                className="workspace-git__status"
                data-status={change.status}
                title={status}
                aria-hidden="true"
              >
                {change.status === '?' ? 'U' : change.status === 'U' ? '!' : change.status}
              </span>
            </button>
          )
        }}
      />
      {changes.length > limit && (
        <button className="workspace-git__more" type="button" onClick={() => setLimit(limit + 150)}>
          {t('workspaceFiles.showMore')}
        </button>
      )}
    </>
  )
}
