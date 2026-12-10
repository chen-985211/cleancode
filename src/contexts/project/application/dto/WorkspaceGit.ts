import type { WorkspaceFileScope } from './WorkspaceFiles'

export type WorkspaceGitStatus = 'A' | 'C' | 'D' | 'M' | 'R' | 'T' | 'U' | '?'
export interface WorkspaceGitChange {
  readonly path: string
  readonly previousPath?: string
  readonly status: WorkspaceGitStatus
}

export type WorkspaceGitOverview =
  | { readonly kind: 'non-repository' }
  | {
      readonly kind: 'repository'
      readonly head: string | null
      readonly branch: string | null
      readonly staged: readonly WorkspaceGitChange[]
      readonly working: readonly WorkspaceGitChange[]
    }

export interface WorkspaceGitCommit {
  readonly id: string
  readonly parents: readonly string[]
  readonly subject: string
}

export interface WorkspaceGitHistory {
  readonly commits: readonly WorkspaceGitCommit[]
  readonly more: boolean
}

export type WorkspaceGitComparison = 'working' | 'staged' | { readonly commit: string }
export interface WorkspaceGitSelection {
  readonly comparison: WorkspaceGitComparison
  readonly change: WorkspaceGitChange
}
export type WorkspaceGitDiff =
  { readonly kind: 'patch'; readonly text: string } | { readonly kind: 'binary' | 'too-large' }

export interface WorkspaceGitApi {
  overview(scope: WorkspaceFileScope): Promise<WorkspaceGitOverview>
  history(
    target: WorkspaceFileScope & { readonly head: string; readonly skip: number }
  ): Promise<WorkspaceGitHistory>
  commitFiles(
    target: WorkspaceFileScope & { readonly commit: string }
  ): Promise<readonly WorkspaceGitChange[]>
  diff(target: WorkspaceFileScope & WorkspaceGitSelection): Promise<WorkspaceGitDiff>
}

export function isWorkspaceGitStatus(value: unknown): value is WorkspaceGitStatus {
  return typeof value === 'string' && /^[ACDMRTU?]$/.test(value)
}

export function isGitObjectId(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value)
}
