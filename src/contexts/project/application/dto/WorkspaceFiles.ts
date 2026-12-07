export const workspaceFilePreviewLimitKiB = 512
export const workspaceMediaPreviewLimitMiB = 32

export interface WorkspaceFileScope {
  readonly projectDirectory: string
  readonly workspaceId: string
  readonly gitBranch?: string | null
}

export interface WorkspaceFileTarget extends WorkspaceFileScope {
  readonly path: string
}

export interface WorkspaceFileSearch extends WorkspaceFileScope {
  readonly query: string
  readonly requestId?: string
}

export interface WorkspaceFileEntry {
  readonly path: string
  readonly kind: 'directory' | 'file'
}

export interface WorkspaceFileMatches {
  readonly paths: readonly string[]
  readonly truncated: boolean
}

export interface WorkspaceFileText {
  readonly detachedHead?: string
  readonly kind: 'text'
  readonly text: string
  readonly revision: string
}

export interface WorkspaceFileEdit {
  readonly detachedHead?: string
  readonly text: string
  readonly expectedRevision: string
}

export type WorkspaceFileSaveResult =
  | { readonly kind: 'saved'; readonly revision: string }
  | { readonly kind: 'conflict'; readonly current: WorkspaceFilePreview }

export type WorkspaceMediaType =
  | 'image/png'
  | 'image/jpeg'
  | 'image/gif'
  | 'image/webp'
  | 'image/avif'
  | 'image/bmp'
  | 'image/x-icon'
  | 'image/svg+xml'
  | 'application/pdf'

interface WorkspaceFileMedia {
  readonly kind: 'media'
  readonly mimeType: WorkspaceMediaType
  readonly bytes: ArrayBuffer
  readonly revision: string
}

export type WorkspaceFilePreview =
  | WorkspaceFileText
  | WorkspaceFileMedia
  | { readonly kind: 'binary' }
  | { readonly kind: 'too-large'; readonly limitMiB?: number }

export interface WorkspaceFileChange {
  readonly path: string
  readonly kind: 'content' | 'entries'
}

// A null batch means that the filesystem could not identify the affected paths.
export type WorkspaceFileChangeListener = (changes: readonly WorkspaceFileChange[] | null) => void

export interface WorkspaceFilesApi {
  setDraftPending?(target: WorkspaceFileTarget, pending: boolean): boolean
  watch(scope: WorkspaceFileScope, notify: WorkspaceFileChangeListener): Promise<() => void>
  list(target: WorkspaceFileTarget): Promise<readonly WorkspaceFileEntry[]>
  search(target: WorkspaceFileSearch): Promise<WorkspaceFileMatches>
  cancelSearch?(requestId: string): Promise<void>
  read(target: WorkspaceFileTarget): Promise<WorkspaceFilePreview>
  save(target: WorkspaceFileTarget & WorkspaceFileEdit): Promise<WorkspaceFileSaveResult>
}

export function workspaceFileParentPath(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash < 0 ? '' : path.slice(0, slash)
}

// Workspace-relative paths use "/" on every host, with "" designating the root.
export function isWorkspacePathAtOrBelow(path: string, ancestor: string): boolean {
  return (
    ancestor === '' ||
    path === ancestor ||
    (path.startsWith(ancestor) && path[ancestor.length] === '/')
  )
}

export function isWorkspaceFilePath(value: unknown, allowRoot = false): value is string {
  if (value === '') return allowRoot
  return (
    typeof value === 'string' &&
    value.length <= 4096 &&
    !value.includes('\\') &&
    !value.includes('\0') &&
    !/^[a-z]:/i.test(value) &&
    value
      .split('/')
      .every(
        (part) => part !== '' && part !== '.' && part !== '..' && part.toLowerCase() !== '.git'
      )
  )
}
