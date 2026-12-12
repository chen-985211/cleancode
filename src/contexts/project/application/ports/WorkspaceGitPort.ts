import type {
  WorkspaceGitChange,
  WorkspaceGitDiff,
  WorkspaceGitHistory,
  WorkspaceGitOverview,
  WorkspaceGitSelection
} from '../dto/WorkspaceGit'

export interface WorkspaceGitPort {
  overview(directory: string): Promise<WorkspaceGitOverview>
  history(
    directory: string,
    head: string,
    skip: number,
    originMain?: string
  ): Promise<WorkspaceGitHistory>
  commitFiles(directory: string, commit: string): Promise<readonly WorkspaceGitChange[]>
  diff(directory: string, selection: WorkspaceGitSelection): Promise<WorkspaceGitDiff>
}
