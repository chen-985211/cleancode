import { memo, useCallback, useContext, useLayoutEffect, useState, type KeyboardEvent } from 'react'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import {
  workspaceFileParentPath,
  type WorkspaceFileEntry,
  type WorkspaceFileScope,
  type WorkspaceFilesApi
} from '../../../application/dto/WorkspaceFiles'
import { FileRequest, FileRequestContent } from './FileRequest'
import { WorkspaceFileIcon } from './WorkspaceFileIcon'
import { WorkspaceFileName } from './WorkspaceFileName'
import type { WorkspaceFileLayout } from './WorkspaceFileLayoutToggle'
import { WorkspaceDirectoryButton, WorkspacePathEntries } from './WorkspacePathEntries'
import { useExpandedDirectories } from './useExpandedDirectories'
import { useFileRequest } from './useFileRequest'
import { WorkspaceFileUpdateListeners } from './useWorkspaceFileUpdates'
import { singleChildDirectory } from './workspaceDirectoryTree'

interface TreeProps {
  readonly api: WorkspaceFilesApi
  readonly scope: WorkspaceFileScope
  readonly selected: string | null
  readonly onSelect: (path: string) => void
}

export const WorkspaceFileTree = memo(function WorkspaceFileTree(
  props: TreeProps & { readonly query: string; readonly layout: WorkspaceFileLayout }
) {
  const { t } = useI18n()
  const { api, scope, query, layout } = props
  const folders = useExpandedDirectories(false)
  const search = useCallback(
    async (signal: AbortSignal) => {
      const requestId = crypto.randomUUID()
      const cancel = () => {
        void api.cancelSearch?.(requestId).catch(() => undefined)
      }
      signal.addEventListener('abort', cancel, { once: true })
      try {
        const matches = await api.search({ ...scope, query, requestId })
        return { entries: matches.paths.map((path) => ({ path })), truncated: matches.truncated }
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    },
    [api, scope, query]
  )
  return (
    <nav
      className={
        layout === 'tree'
          ? 'workspace-files__entries workspace-file-tree'
          : 'workspace-files__entries'
      }
      aria-label={t('workspaceFiles.list')}
      onKeyDown={navigateEntries}
    >
      {query ? (
        <FileRequest key={query} kind="search" load={search} delay={150}>
          {(matches) => (
            <>
              {matches.entries.length ? (
                <WorkspacePathEntries
                  entries={matches.entries}
                  layout={layout}
                  renderFile={({ path }) => (
                    <FileRow path={path} {...props} labelPath showDirectory={layout === 'list'} />
                  )}
                />
              ) : (
                <p className="workspace-files__notice">{t('workspaceFiles.noMatches')}</p>
              )}
              {matches.truncated && (
                <p className="workspace-files__notice">{t('workspaceFiles.partial')}</p>
              )}
            </>
          )}
        </FileRequest>
      ) : layout === 'list' ? (
        <FlatWorkspaceFiles {...props} />
      ) : (
        <DirectoryContents {...props} {...folders} path="" />
      )}
    </nav>
  )
})

type DirectoryProps = TreeProps & ReturnType<typeof useExpandedDirectories>

function DirectoryContents(
  props: DirectoryProps & {
    readonly path: string
    readonly expanded?: boolean
    readonly onRowPathChange?: (path: string) => void
  }
) {
  const { api, scope, path, expanded = true, onRowPathChange, rememberExpanded } = props
  const load = useCallback(() => api.list({ ...scope, path }), [api, scope, path])
  const listeners = useContext(WorkspaceFileUpdateListeners)
  const result = useFileRequest(load, { kind: 'directory', path }, listeners)
  const child =
    onRowPathChange && result && 'value' in result
      ? singleChildDirectory(path, result.value)
      : undefined
  useLayoutEffect(() => {
    if (!onRowPathChange) return
    if (!child) onRowPathChange(path)
    else if (expanded) rememberExpanded(child)
  }, [onRowPathChange, path, child, expanded, rememberExpanded])
  // Each directory in the row keeps watching for siblings that would split the displayed path.
  if (child) return <DirectoryContents {...props} key={child} path={child} />
  if (!expanded) return null
  const contents = (
    <FileRequestContent kind="directory" result={result}>
      {(entries) => <DirectoryRows {...props} entries={entries} />}
    </FileRequestContent>
  )
  return onRowPathChange ? <div className="workspace-file-children">{contents}</div> : contents
}

function DirectoryRows(
  props: DirectoryProps & { readonly entries: readonly WorkspaceFileEntry[] }
) {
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

function DirectoryRow(props: DirectoryProps & { readonly path: string }) {
  const [endPath, setEndPath] = useState(props.path)
  const folder = props.folderState(props.path, endPath)
  return (
    <>
      <WorkspaceDirectoryButton
        path={endPath}
        parent={workspaceFileParentPath(props.path)}
        {...folder}
      />
      {props.wasVisited(props.path) && (
        <DirectoryContents {...props} expanded={folder.expanded} onRowPathChange={setEndPath} />
      )}
    </>
  )
}

function FileRow({
  path,
  selected,
  onSelect,
  showDirectory = false,
  labelPath = false
}: Pick<TreeProps, 'selected' | 'onSelect'> & {
  readonly path: string
  readonly showDirectory?: boolean
  readonly labelPath?: boolean
}) {
  return (
    <button
      type="button"
      className="workspace-file-row"
      aria-current={selected === path ? 'true' : undefined}
      aria-label={labelPath || showDirectory ? path : undefined}
      title={path}
      onClick={() => onSelect(path)}
    >
      <WorkspaceFileIcon path={path} />
      <WorkspaceFileName path={path} showDirectory={showDirectory} />
    </button>
  )
}

function FlatWorkspaceFiles(props: TreeProps) {
  const { t } = useI18n()
  const { api, scope } = props
  const [limit, setLimit] = useState(150)
  const load = useCallback(
    async (signal: AbortSignal) => {
      const directories = ['']
      const paths: string[] = []
      let partial = false
      // Bound directory reads as well as rows, including workspaces with many empty folders.
      for (const [index, path] of directories.entries()) {
        if (index >= limit) return { paths, more: true, partial }
        signal.throwIfAborted()
        let entries: readonly WorkspaceFileEntry[]
        try {
          entries = await api.list({ ...scope, path })
        } catch (error) {
          if (!path) throw error
          partial = true
          continue
        }
        signal.throwIfAborted()
        for (const entry of entries) {
          if (entry.kind === 'directory') directories.push(entry.path)
          else if (paths.length === limit) return { paths, more: true, partial }
          else paths.push(entry.path)
        }
      }
      return { paths, more: false, partial }
    },
    [api, scope, limit]
  )
  return (
    <FileRequest kind="search" load={load} delay={150}>
      {({ paths, more, partial }) => (
        <>
          <ul>
            {paths.map((path) => (
              <li key={path}>
                <FileRow {...props} path={path} showDirectory />
              </li>
            ))}
          </ul>
          {more && (
            <button
              className="workspace-file-row"
              type="button"
              onClick={() => setLimit(limit + 150)}
            >
              {t('workspaceFiles.showMore')}
            </button>
          )}
          {partial && <p className="workspace-files__notice">{t('workspaceFiles.partial')}</p>}
          {!paths.length && !more && !partial && (
            <p className="workspace-files__notice">{t('workspaceFiles.emptyFolder')}</p>
          )}
        </>
      )}
    </FileRequest>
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
