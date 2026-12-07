import type {
  WorkspaceFileChangeListener,
  WorkspaceFileEdit,
  WorkspaceFileEntry,
  WorkspaceFileMatches,
  WorkspaceFilePreview,
  WorkspaceFileSaveResult
} from '../dto/WorkspaceFiles'

export interface WorkspaceFilesPort {
  watch(root: string, notify: WorkspaceFileChangeListener): Promise<() => void>
  list(root: string, path: string): Promise<readonly WorkspaceFileEntry[]>
  search(root: string, query: string, signal?: AbortSignal): Promise<WorkspaceFileMatches>
  read(root: string, path: string): Promise<WorkspaceFilePreview>
  save(
    root: string,
    path: string,
    edit: WorkspaceFileEdit,
    verifyWorkspace: () => Promise<void>
  ): Promise<WorkspaceFileSaveResult>
}
