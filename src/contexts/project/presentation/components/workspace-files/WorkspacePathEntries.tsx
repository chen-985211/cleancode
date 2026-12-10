import { useMemo, type ReactNode } from 'react'
import type { WorkspaceFileLayout } from './WorkspaceFileLayoutToggle'
import { useExpandedDirectories } from './useExpandedDirectories'
import { groupWorkspacePaths, singleChildDirectory } from './workspaceDirectoryTree'

interface PathEntry {
  readonly path: string
}
export function WorkspaceDirectoryButton({
  path,
  parent,
  expanded,
  onToggle
}: {
  readonly path: string
  readonly parent: string
  readonly expanded: boolean
  readonly onToggle: () => void
}) {
  return (
    <button
      type="button"
      className="workspace-file-row"
      title={path}
      aria-expanded={expanded}
      onClick={onToggle}
    >
      <svg
        className="workspace-file-icon workspace-file-row__caret"
        viewBox="0 0 16 16"
        aria-hidden="true"
      >
        <use href="#file-tree-icon-chevron" />
      </svg>
      <span>{(parent ? path.slice(parent.length + 1) : path).replaceAll('/', ' / ')}</span>
    </button>
  )
}

export function WorkspacePathEntries<T extends PathEntry>({
  entries,
  layout,
  renderFile
}: {
  readonly entries: readonly T[]
  readonly layout: WorkspaceFileLayout
  readonly renderFile: (entry: T) => ReactNode
}) {
  const { folderState } = useExpandedDirectories(true)
  const tree = useMemo(
    () => (layout === 'tree' ? groupWorkspacePaths(entries) : null),
    [entries, layout]
  )
  function file(entry: T) {
    return <li key={'file:' + entry.path}>{renderFile(entry)}</li>
  }
  function directoryRows(directories: NonNullable<typeof tree>, parent: string) {
    return (
      <ul className={parent === '' ? 'workspace-file-tree' : undefined}>
        {directories.get(parent)!.map((entry) => {
          if (entry.kind === 'file') return file(entry.file)
          let path = entry.path
          let child: string | undefined
          while ((child = singleChildDirectory(path, directories.get(path)!))) path = child
          const folder = folderState(entry.path, path)
          return (
            <li key={'directory:' + entry.path}>
              <WorkspaceDirectoryButton path={path} parent={parent} {...folder} />
              {folder.expanded && (
                <div className="workspace-file-children">{directoryRows(directories, path)}</div>
              )}
            </li>
          )
        })}
      </ul>
    )
  }
  return tree ? directoryRows(tree, '') : <ul>{entries.map(file)}</ul>
}
