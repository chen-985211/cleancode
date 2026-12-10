import { useCallback, useMemo, useState } from 'react'
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import type { WorkspaceFileScope } from '../../../application/dto/WorkspaceFiles'
import type {
  WorkspaceGitApi,
  WorkspaceGitCommit,
  WorkspaceGitHistory as HistoryPage,
  WorkspaceGitSelection
} from '../../../application/dto/WorkspaceGit'
import { FileRequest } from './FileRequest'
import { WorkspaceGitFiles } from './WorkspaceGitFiles'
import type { WorkspaceFileLayout } from './WorkspaceFileLayoutToggle'

interface Props {
  readonly layout: WorkspaceFileLayout
  readonly api: WorkspaceGitApi
  readonly scope: WorkspaceFileScope
  readonly head: string
  readonly branch: string | null
  readonly selected: WorkspaceGitSelection | null
  readonly onSelect: (selection: WorkspaceGitSelection) => void
}

// A lane holds the next parent expected there. Several children can converge on the same lane.
function layoutCommits(commits: readonly WorkspaceGitCommit[], incoming: readonly string[]) {
  let lanes = [...incoming]
  const x = (index: number) => 7 + index * 10
  const rows = commits.map((commit) => {
    const before = lanes
    const existing = before.indexOf(commit.id)
    const column = existing < 0 ? before.length : existing
    lanes = before.filter((id) => id !== commit.id)
    let insert = column
    for (const parent of commit.parents) {
      if (!lanes.includes(parent)) lanes.splice(insert++, 0, parent)
    }
    const paths: string[] = []
    before.forEach((id, index) => {
      const start = x(index)
      if (id === commit.id) paths.push(`M${start} 0v14`)
      else {
        const end = x(lanes.indexOf(id))
        paths.push(`M${start} 0C${start} 14 ${end} 14 ${end} 28`)
      }
    })
    const dot = x(column)
    for (const parent of commit.parents) {
      const end = x(lanes.indexOf(parent))
      paths.push(`M${dot} 14C${dot} 23 ${end} 19 ${end} 28`)
    }
    return {
      commit,
      dot,
      width: x(Math.max(column + 1, before.length, lanes.length) - 1) + 7,
      path: paths.join(' '),
      continuation: lanes.map((_, index) => `M${x(index)} 0v1`).join(' ')
    }
  })
  return { rows, lanes }
}

const noLanes: readonly string[] = []
export function WorkspaceGitHistory({
  skip = 0,
  lanes = noLanes,
  ...props
}: Props & { skip?: number; lanes?: readonly string[] }) {
  const { api, scope, head } = props
  const load = useCallback(() => api.history({ ...scope, head, skip }), [api, scope, head, skip])
  return (
    <FileRequest load={load} kind="revision">
      {(page) => <CommitPage {...props} skip={skip} incoming={lanes} page={page} />}
    </FileRequest>
  )
}

function CommitPage({
  incoming,
  page,
  skip,
  ...props
}: Props & { incoming: readonly string[]; page: HistoryPage; skip: number }) {
  const { t } = useI18n()
  const [more, setMore] = useState(false)
  const graph = useMemo(() => layoutCommits(page.commits, incoming), [page, incoming])
  return (
    <>
      {graph.rows.map((row) => (
        <CommitRow key={row.commit.id} row={row} {...props} />
      ))}
      {page.more &&
        (more ? (
          <WorkspaceGitHistory {...props} lanes={graph.lanes} skip={skip + page.commits.length} />
        ) : (
          <button className="workspace-git__more" type="button" onClick={() => setMore(true)}>
            {t('workspaceGit.older')}
          </button>
        ))}
    </>
  )
}

function CommitRow({
  row,
  api,
  scope,
  head,
  branch,
  layout,
  selected,
  onSelect
}: Props & { row: ReturnType<typeof layoutCommits>['rows'][number] }) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const { commit } = row
  const load = useCallback(
    () => api.commitFiles({ ...scope, commit: commit.id }),
    [scope, api, commit.id]
  )
  const checkedOut = head === commit.id
  return (
    <div className="workspace-git__commit">
      <button
        type="button"
        className="workspace-file-row workspace-git__commit-button"
        aria-expanded={expanded}
        title={commit.subject + '\n' + commit.id}
        onClick={() => setExpanded((open) => !open)}
      >
        <svg
          width={row.width}
          height="28"
          viewBox={'0 0 ' + row.width + ' 28'}
          aria-hidden="true"
          className="workspace-git__graph"
        >
          <path d={row.path} fill="none" stroke="currentColor" strokeWidth="1.5" />
          <circle
            cx={row.dot}
            cy="14"
            r={checkedOut ? 4.3 : 3.4}
            fill="var(--cc-surface)"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          {checkedOut && <circle cx={row.dot} cy="14" r="1.8" fill="currentColor" />}
        </svg>
        <CaretDownIcon className="workspace-file-row__caret" size={12} aria-hidden="true" />
        <span className="workspace-git__subject">{commit.subject || commit.id.slice(0, 8)}</span>
        {checkedOut && <span className="workspace-git__branch">{branch ?? 'HEAD'}</span>}
        <code>{commit.id.slice(0, 7)}</code>
      </button>
      {expanded && (
        <div
          className="workspace-git__commit-files"
          style={{ gridTemplateColumns: `min(${row.width}px, 35%) minmax(0, 1fr)` }}
        >
          <svg
            className="workspace-git__continuation"
            viewBox={`0 0 ${row.width} 1`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d={row.continuation}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <div>
            <FileRequest load={load} kind="revision">
              {(changes) =>
                changes.length ? (
                  <WorkspaceGitFiles
                    layout={layout}
                    changes={changes}
                    comparison={{ commit: commit.id }}
                    selected={selected}
                    onSelect={onSelect}
                  />
                ) : (
                  <p className="workspace-files__notice">{t('workspaceGit.emptyCommit')}</p>
                )
              }
            </FileRequest>
          </div>
        </div>
      )}
    </div>
  )
}
