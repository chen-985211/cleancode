import type {
  WorkspaceFileEntry,
  WorkspaceFileMatches,
  WorkspaceFilePreview
} from '../dto/WorkspaceFiles'

export interface WorkspaceFilesPort {
  list(root: string, path: string): Promise<readonly WorkspaceFileEntry[]>
  search(root: string, query: string): Promise<WorkspaceFileMatches>
  read(root: string, path: string): Promise<WorkspaceFilePreview>
}
