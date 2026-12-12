import { useCallback, useId, useMemo, useState } from 'react'
import type { Icon } from '@phosphor-icons/react'
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import { GitCommitIcon } from '@phosphor-icons/react/dist/csr/GitCommit'
import { RadioButtonIcon } from '@phosphor-icons/react/dist/csr/RadioButton'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import type { WorkspaceFileScope } from '../../../application/dto/WorkspaceFiles'
import {
  classifyGitHistory,
  workspaceGitMainBranch,
  type WorkspaceGitAncestry,
  type WorkspaceGitApi,
  type WorkspaceGitHistory as HistoryPage,
  type WorkspaceGitUpstream,
  type WorkspaceGitSelection
} from '../../../application/dto/WorkspaceGit'
import { useCommitFilesMotion } from '../../motion/useCommitFilesMotion'
import { FileRequest } from './FileRequest'
import { WorkspaceGitFiles } from './WorkspaceGitFiles'
import type { WorkspaceFileLayout } from './WorkspaceFileLayoutToggle'

interface Props {
  readonly layout: WorkspaceFileLayout
  readonly api: WorkspaceGitApi
  readonly scope: WorkspaceFileScope
  readonly head: string
  readonly branch: string | null
  readonly upstream?: WorkspaceGitUpstream
  readonly selected: WorkspaceGitSelection | null
  readonly onSelect: (selection: WorkspaceGitSelection) => void
}

type GraphRole = 'current' | 'upstream' | 'base' | 'unknown'

interface Lane {
  readonly id: string
  readonly role: GraphRole
}

interface Continuation {
  readonly lanes: readonly Lane[]
  readonly ancestry?: WorkspaceGitAncestry
  readonly originMain?: string
}

// Fit dense merges in the narrow sidebar without scaling the circles or row height.
// Both sides of a row boundary use the same lane count, even across pages.
const laneInset = 7.5
function laneX(index: number, count: number) {
  const spacing = Math.min(11, 44 / Math.max(1, count - 1))
  return laneInset + index * spacing
}

// A lane holds the next parent expected there. Several children can converge on the same lane.
function layoutCommits(
  page: HistoryPage,
  incoming: Continuation | undefined,
  head: string,
  upstream?: WorkspaceGitUpstream
) {
  const ancestry = incoming?.ancestry ?? page.originMain
  const originMain = incoming?.originMain ?? page.originMain?.id
  const { commits, next } = classifyGitHistory(page.commits, ancestry)
  // A tracking ref is not also a base. If both tips coincide, the checkout
  // owns the line and the upstream is shown only as a badge.
  const tracksMain = upstream?.name === workspaceGitMainBranch
  const upstreamId = tracksMain ? originMain : upstream?.id
  const base = tracksMain ? undefined : originMain
  const initial = originMain || upstreamId ? 'current' : 'unknown'
  function roleFor(id: string, shared: boolean, inherited: GraphRole): GraphRole {
    if (id === head) return initial
    if (id === upstreamId) return 'upstream'
    if (base && base !== head && shared) return 'base'
    return inherited
  }
  let lanes = [...(incoming?.lanes ?? [])]
  const rows = commits.map((commit) => {
    const before = lanes
    const existing = before.findIndex((lane) => lane.id === commit.id)
    const column = existing < 0 ? before.length : existing
    const role = roleFor(commit.id, commit.membership === 'main', before[column]?.role ?? initial)
    lanes = before.filter((lane) => lane.id !== commit.id)
    let insert = column
    const dot = laneX(column, Math.max(before.length, column + 1))
    const paths: { d: string; role: GraphRole }[] = []
    for (const parent of commit.parents) {
      const target = lanes.findIndex((lane) => lane.id === parent)
      const parentRole =
        commit.parents.length > 1
          ? roleFor(parent, !!ancestry?.shared.includes(parent), role)
          : role
      if (target < 0) lanes.splice(insert++, 0, { id: parent, role: parentRole })
      else if (parentRole === 'base') lanes[target] = { id: parent, role: parentRole }
    }
    const points = lanes.map((lane, index) => ({ ...lane, x: laneX(index, lanes.length) }))
    const targets = new Map(points.map((point) => [point.id, point]))
    before.forEach((lane, index) => {
      const start = laneX(index, before.length)
      const end = targets.get(lane.id)?.x ?? dot
      const d =
        lane.id === commit.id ? `M${start} 0v14` : `M${start} 0C${start} 14 ${end} 14 ${end} 28`
      paths.push({ d, role: lane.role })
    })
    for (const parent of commit.parents) {
      const { x: end, role } = targets.get(parent)!
      paths.push({
        d: `M${dot} 14C${dot} 23 ${end} 19 ${end} 28`,
        role
      })
    }
    const count = Math.max(column + 1, before.length, lanes.length)
    return {
      commit,
      dot,
      role,
      atBase: commit.id === base,
      upstream: commit.id === upstreamId ? upstream?.name : undefined,
      width: laneX(count - 1, count) + laneInset,
      paths,
      continuation: points.map(({ x, role }) => ({ d: `M${x} 0v1`, role }))
    }
  })
  return { rows, continuation: { lanes, originMain, ancestry: next } }
}

export function WorkspaceGitHistory({
  skip = 0,
  incoming,
  originMain,
  ...props
}: Props & { skip?: number; incoming?: Continuation; originMain?: string }) {
  const { api, scope, head } = props
  const load = useCallback(
    () => api.history({ ...scope, head, skip, ...(originMain ? { originMain } : {}) }),
    [api, scope, head, skip, originMain]
  )
  return (
    <FileRequest load={load} kind="revision">
      {(page) => <CommitPage {...props} skip={skip} incoming={incoming} page={page} />}
    </FileRequest>
  )
}

function CommitPage({
  incoming,
  page,
  skip,
  ...props
}: Props & { incoming?: Continuation; page: HistoryPage; skip: number }) {
  const { t } = useI18n()
  const [more, setMore] = useState(false)
  const { head, upstream } = props
  const graph = useMemo(
    () => layoutCommits(page, incoming, head, upstream),
    [page, incoming, head, upstream]
  )
  return (
    <>
      {graph.rows.map((row) => (
        <CommitRow key={row.commit.id} row={row} {...props} />
      ))}
      {page.more &&
        (more ? (
          <WorkspaceGitHistory
            {...props}
            incoming={graph.continuation}
            skip={skip + page.commits.length}
          />
        ) : (
          <button className="workspace-git__more" type="button" onClick={() => setMore(true)}>
            {t('workspaceGit.older')}
          </button>
        ))}
    </>
  )
}

function RefBadge({
  name,
  lane,
  icon: Glyph,
  compact
}: {
  name: string
  lane: GraphRole
  icon?: Icon
  compact?: boolean
}) {
  return (
    <span
      className="workspace-git__branch"
      data-lane={lane}
      title={name}
      role={compact ? 'img' : undefined}
      aria-label={compact ? name : undefined}
    >
      {Glyph ? (
        <Glyph size={16} aria-hidden="true" />
      ) : (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M4.25 12.5a3 3 0 0 1 0-6h.25a3.5 3.5 0 0 1 7 0h.25a3 3 0 0 1 0 6Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {!compact && <span>{name}</span>}
    </span>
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
  const filesId = useId()
  const { viewportRef, contentRef, isPresent, surfaceProps } = useCommitFilesMotion(expanded)
  const { commit } = row
  const load = useCallback(
    () => api.commitFiles({ ...scope, commit: commit.id }),
    [scope, api, commit.id]
  )
  const checkedOut = head === commit.id
  const description =
    commit.membership === 'unknown'
      ? undefined
      : t(commit.membership === 'main' ? 'workspaceGit.inMain' : 'workspaceGit.outsideMain', {
          branch: workspaceGitMainBranch
        })
  return (
    <div className="workspace-git__commit">
      <button
        type="button"
        className="workspace-file-row workspace-git__commit-button"
        data-head={checkedOut || undefined}
        aria-expanded={expanded}
        aria-controls={isPresent ? filesId : undefined}
        aria-description={description}
        title={[commit.subject, commit.id, description].filter(Boolean).join('\n')}
        onClick={() => setExpanded((open) => !open)}
      >
        <svg
          width={row.width}
          height="100%"
          aria-hidden="true"
          className="workspace-git__graph"
          data-lane={row.role}
        >
          {/* Only the lines stretch when the row grows for touch input. */}
          <svg viewBox={`0 0 ${row.width} 28`} preserveAspectRatio="none">
            {row.paths.map(({ d, role }) => (
              <path key={d} d={d} data-lane={role} />
            ))}
          </svg>
          <circle cx={row.dot} cy="50%" r={checkedOut ? 8 : 6} fill="var(--row-surface)" />
          <circle
            cx={row.dot}
            cy="50%"
            r={checkedOut ? 5 : 4}
            fill={checkedOut ? 'var(--row-surface)' : 'currentColor'}
            stroke={checkedOut ? 'currentColor' : 'none'}
            strokeWidth="2"
          />
        </svg>
        <span className="workspace-git__subject">{commit.subject || commit.id.slice(0, 8)}</span>
        <CaretDownIcon className="workspace-file-row__caret" size={13} aria-hidden="true" />
        {(checkedOut || row.upstream || row.atBase) && (
          <span className="workspace-git__refs">
            {checkedOut && (
              <RefBadge
                name={branch ?? 'HEAD'}
                lane={row.role}
                icon={branch ? RadioButtonIcon : GitCommitIcon}
              />
            )}
            {row.upstream && (
              <RefBadge name={row.upstream} lane="upstream" compact={checkedOut || row.atBase} />
            )}
            {row.atBase && (
              <RefBadge
                name={workspaceGitMainBranch}
                lane="base"
                compact={checkedOut && !!row.upstream}
              />
            )}
          </span>
        )}
        <code>{commit.id.slice(0, 7)}</code>
      </button>
      {isPresent && (
        <div
          ref={viewportRef}
          id={filesId}
          {...surfaceProps}
          className="workspace-git__commit-files"
          style={{ gridTemplateColumns: `${row.width}px minmax(0, 1fr)` }}
        >
          <svg
            className="workspace-git__continuation"
            viewBox={`0 0 ${row.width} 1`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {row.continuation.map(({ d, role }) => (
              <path key={d} d={d} data-lane={role} />
            ))}
          </svg>
          <div ref={contentRef} className="workspace-git__commit-content">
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
