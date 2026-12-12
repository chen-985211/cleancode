type WorkspaceGitMembership = 'main' | 'local' | 'unknown'

export interface WorkspaceGitAncestry {
  readonly shared: readonly string[]
  readonly shallow: boolean
}

// Git lists children before parents. Starting with every merge base, carry only
// the shared ancestors we haven't visited yet, including across page breaks.
export function classifyGitHistory<T extends { id: string; parents: readonly string[] }>(
  commits: readonly T[],
  ancestry?: WorkspaceGitAncestry
) {
  const shared = new Set(ancestry?.shared)
  const outside = !ancestry || ancestry.shallow ? 'unknown' : 'local'
  const classified = commits.map((commit) => {
    const included = shared.delete(commit.id)
    if (included) {
      for (const parent of commit.parents) shared.add(parent)
    }
    const membership: WorkspaceGitMembership = included ? 'main' : outside
    return { ...commit, membership }
  })
  return {
    commits: classified,
    next: ancestry && { shared: [...shared], shallow: ancestry.shallow }
  }
}
