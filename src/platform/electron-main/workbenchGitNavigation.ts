import { isDeepStrictEqual } from 'node:util'
import type { GitBranchNavigationSnapshot } from '../../contexts/project/application/dto/GitBranchNavigationSnapshot'
import type { ProjectSnapshot } from '../../contexts/project/application/dto/ProjectSnapshot'

// Selections can reuse the previous list. Synchronization supplies its own fresh
// inspection. Other lifecycle changes require an independent read.
export type WorkbenchGitSource = 'selection' | GitBranchNavigationSnapshot

interface Entry {
  readonly scope: string
  navigation?: GitBranchNavigationSnapshot
}

// Changing the active canvas does not change a project's Git checkouts.
function scopeOf(project: ProjectSnapshot): string {
  return JSON.stringify([
    project.id,
    ...project.workspaces.map(({ workspaceId, directory, gitBranch }) => [
      workspaceId,
      directory,
      gitBranch
    ])
  ])
}

export function createWorkbenchGitNavigation(
  list: (projectDirectory: string) => Promise<GitBranchNavigationSnapshot>
) {
  const entries = new Map<string, Entry>()
  return {
    async read(
      project: ProjectSnapshot,
      source?: WorkbenchGitSource
    ): Promise<{ navigation: GitBranchNavigationSnapshot; publish?: () => void }> {
      const scope = scopeOf(project)
      const previous = entries.get(project.directory)
      if (source === 'selection' && previous?.scope === scope && previous.navigation) {
        return { navigation: previous.navigation }
      }

      // Only the newest read owns the slot. A forgotten or superseded read can
      // finish for its caller, but cannot repopulate the slot.
      const entry: Entry = { scope }
      entries.set(project.directory, entry)
      try {
        const navigation = source && source !== 'selection' ? source : await list(project.directory)
        // Only a complete workbench can acknowledge this refresh. Otherwise the
        // next synchronization must still report the change to the renderer.
        return {
          navigation,
          publish() {
            entry.navigation = navigation
          }
        }
      } catch (error) {
        if (entries.get(project.directory) === entry) entries.delete(project.directory)
        throw error
      }
    },
    matches(project: ProjectSnapshot, navigation: GitBranchNavigationSnapshot) {
      const current = entries.get(project.directory)
      return (
        current?.scope === scopeOf(project) && isDeepStrictEqual(current.navigation, navigation)
      )
    },
    forget(directory: string) {
      entries.delete(directory)
    }
  }
}
