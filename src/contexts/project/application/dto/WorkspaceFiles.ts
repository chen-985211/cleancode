export const workspaceFilePreviewLimitKiB = 512

export interface WorkspaceFileScope {
  readonly projectDirectory: string
  readonly workspaceId: string
}

export interface WorkspaceFileTarget extends WorkspaceFileScope {
  readonly path: string
}

export interface WorkspaceFileSearch extends WorkspaceFileScope {
  readonly query: string
}

export interface WorkspaceFileEntry {
  readonly path: string
  readonly kind: 'directory' | 'file'
}

export interface WorkspaceFileMatches {
  readonly paths: readonly string[]
  readonly truncated: boolean
}

export type WorkspaceFilePreview =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'binary' }
  | { readonly kind: 'too-large' }

export interface WorkspaceFilesApi {
  list(target: WorkspaceFileTarget): Promise<readonly WorkspaceFileEntry[]>
  search(target: WorkspaceFileSearch): Promise<WorkspaceFileMatches>
  read(target: WorkspaceFileTarget): Promise<WorkspaceFilePreview>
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
