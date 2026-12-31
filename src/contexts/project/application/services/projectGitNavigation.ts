import type { GitBranchNavigationSnapshot } from '../dto/GitBranchNavigationSnapshot'
import type { ProjectSnapshot } from '../dto/ProjectSnapshot'
import type { GitRepositoryInspection } from '../ports/GitWorkspacePort'

export function projectGitNavigation(
  project: ProjectSnapshot,
  inspection: GitRepositoryInspection
): GitBranchNavigationSnapshot {
  if (!inspection.isGitRepository) {
    return { branches: [] }
  }

  const mainWorkspace = project.workspaces.find(
    (workspace) => workspace.workspaceKind === 'default'
  )
  const mainGitBranch = mainWorkspace?.gitBranch ?? inspection.currentBranch

  return {
    ...(inspection.worktrees
      ? {
          worktrees: inspection.worktrees.map(({ directory, isLocked, lockReason }) => ({
            directory,
            isLocked,
            lockReason
          }))
        }
      : {}),
    branches: inspection.branches.map((branch) => {
      const isMainWorkspaceBranch = branch.name === mainGitBranch
      const isCheckedOutInAnotherWorktree = Boolean(
        branch.worktreeDirectory && !isMainWorkspaceBranch
      )

      return {
        name: branch.name,
        isCurrent: isMainWorkspaceBranch,
        isMainWorkspaceBranch,
        worktreeDirectory: branch.worktreeDirectory,
        isSelectableInMainWorkspace: !isMainWorkspaceBranch && !isCheckedOutInAnotherWorktree,
        isLocked: branch.isLocked,
        lockReason: branch.lockReason
      }
    })
  }
}
