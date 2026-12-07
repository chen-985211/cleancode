import { memo, useCallback, useState, type KeyboardEvent } from 'react'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import type {
  WorkspaceFileEntry,
  WorkspaceFileScope,
  WorkspaceFilesApi
} from '../../../application/dto/WorkspaceFiles'
import { FileRequest } from './FileRequest'
import { WorkspaceFileIcon } from './WorkspaceFileIcon'

interface TreeProps {
  readonly api: WorkspaceFilesApi
  readonly scope: WorkspaceFileScope
  readonly selected: string | null
  readonly onSelect: (path: string) => void
}

export const WorkspaceFileTree = memo(function WorkspaceFileTree(
  props: TreeProps & { readonly query: string }
) {
  const { t } = useI18n()
  const { api, scope, query } = props
  const search = useCallback(
    async (signal: AbortSignal) => {
      const requestId = crypto.randomUUID()
      const cancel = () => {
        void api.cancelSearch?.(requestId).catch(() => undefined)
      }
      signal.addEventListener('abort', cancel, { once: true })
      try {
        return await api.search({ ...scope, query, requestId })
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    },
    [api, scope, query]
  )
  return (
    <nav
      className="workspace-files__entries"
      aria-label={t('workspaceFiles.list')}
      onKeyDown={navigateEntries}
    >
      {query ? (
        <FileRequest key={query} kind="search" load={search} delay={150}>
          {(matches) => (
            <>
              {matches.paths.length ? (
                <ul>
                  {matches.paths.map((path) => (
                    <li key={path}>
                      <FileRow path={path} {...props} fullPath />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="workspace-files__notice">{t('workspaceFiles.noMatches')}</p>
              )}
              {matches.truncated && (
                <p className="workspace-files__notice">{t('workspaceFiles.partial')}</p>
              )}
            </>
          )}
        </FileRequest>
      ) : (
        <DirectoryContents {...props} path="" />
      )}
    </nav>
  )
})

function DirectoryContents(props: TreeProps & { readonly path: string }) {
  const { api, scope, path } = props
  const load = useCallback(() => api.list({ ...scope, path }), [api, scope, path])
  return (
    <FileRequest kind="directory" path={path} load={load}>
      {(entries) => <DirectoryRows {...props} entries={entries} />}
    </FileRequest>
  )
}

function DirectoryRows(props: TreeProps & { readonly entries: readonly WorkspaceFileEntry[] }) {
  const { t } = useI18n()
  const [limit, setLimit] = useState(150)
  if (!props.entries.length)
    return <p className="workspace-files__notice">{t('workspaceFiles.emptyFolder')}</p>
  return (
    <ul>
      {props.entries.slice(0, limit).map((entry) => (
        <li key={entry.path}>
          {entry.kind === 'directory' ? (
            <DirectoryRow {...props} path={entry.path} />
          ) : (
            <FileRow {...props} path={entry.path} />
          )}
        </li>
      ))}
      {limit < props.entries.length && (
        <li>
          <button
            className="workspace-file-row"
            type="button"
            onClick={() => setLimit(limit + 150)}
          >
            {t('workspaceFiles.showMore')}
          </button>
        </li>
      )}
    </ul>
  )
}

function DirectoryRow(props: TreeProps & { readonly path: string }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <>
      <button
        type="button"
        className="workspace-file-row"
        title={props.path}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <svg
          className="workspace-file-icon workspace-file-row__caret"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <use href="#file-tree-icon-chevron" />
        </svg>
        <span>{props.path.split('/').at(-1)}</span>
      </button>
      {expanded && (
        <div className="workspace-file-children">
          <DirectoryContents {...props} />
        </div>
      )}
    </>
  )
}

function FileRow({
  path,
  selected,
  onSelect,
  fullPath
}: Pick<TreeProps, 'selected' | 'onSelect'> & {
  readonly path: string
  readonly fullPath?: boolean
}) {
  return (
    <button
      type="button"
      className="workspace-file-row"
      aria-current={selected === path ? 'true' : undefined}
      title={path}
      onClick={() => onSelect(path)}
    >
      <WorkspaceFileIcon path={path} />
      <span>{fullPath ? path : path.split('/').at(-1)}</span>
    </button>
  )
}

function navigateEntries(event: KeyboardEvent<HTMLElement>) {
  if (!(event.target instanceof HTMLButtonElement)) return
  const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
  const current = buttons.indexOf(event.target)
  const expanded = event.target.getAttribute('aria-expanded')
  if (
    (event.key === 'ArrowRight' && expanded === 'false') ||
    (event.key === 'ArrowLeft' && expanded === 'true')
  ) {
    event.preventDefault()
    event.target.click()
  } else if (event.key === 'ArrowLeft') {
    const parent = event.target.closest('.workspace-file-children')?.previousElementSibling
    if (parent instanceof HTMLButtonElement) {
      event.preventDefault()
      parent.focus()
    }
  } else {
    const next = { ArrowUp: current - 1, ArrowDown: current + 1, Home: 0, End: buttons.length - 1 }[
      event.key
    ]
    if (next !== undefined) {
      event.preventDefault()
      buttons[Math.min(buttons.length - 1, Math.max(0, next))]?.focus()
    }
  }
}
