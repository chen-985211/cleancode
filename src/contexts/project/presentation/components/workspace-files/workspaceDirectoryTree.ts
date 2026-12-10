import {
  workspaceFileParentPath,
  type WorkspaceFileEntry
} from '../../../application/dto/WorkspaceFiles'

export function singleChildDirectory(parent: string, entries: readonly WorkspaceFileEntry[]) {
  const [child] = entries
  if (entries.length !== 1 || child.kind !== 'directory') return undefined
  return workspaceFileParentPath(child.path) === parent ? child.path : undefined
}

type TreeEntry<T> =
  | { readonly kind: 'directory'; readonly path: string }
  | { readonly kind: 'file'; readonly path: string; readonly file: T }

export function groupWorkspacePaths<T extends { readonly path: string }>(files: readonly T[]) {
  const directories = new Map<string, TreeEntry<T>[]>([['', []]])
  for (const file of files) {
    let parent = ''
    for (const name of file.path.split('/').slice(0, -1)) {
      const path = parent ? parent + '/' + name : name
      if (!directories.has(path)) {
        directories.get(parent)!.push({ kind: 'directory', path })
        directories.set(path, [])
      }
      parent = path
    }
  }
  // Keep directories ahead of files and preserve the source order within each group.
  for (const file of files) {
    directories
      .get(workspaceFileParentPath(file.path))!
      .push({ kind: 'file', path: file.path, file })
  }
  return directories
}
