import { createWorkbenchGitNavigation } from '../../../src/platform/electron-main/workbenchGitNavigation'
import type { GitBranchNavigationSnapshot } from '../../../src/contexts/project/application/dto/GitBranchNavigationSnapshot'
import { createWorkbenchSnapshot } from '../../fixtures/presentation/appShellFixtures'
import { createDeferred } from '../../fixtures/deferred'

const { project } = createWorkbenchSnapshot('/app', 'app', { gitBranch: 'main' })
const first = {
  branches: [],
  worktrees: [{ directory: '/app/feature', isLocked: false, lockReason: null }]
}
const locked = {
  branches: [],
  worktrees: [{ directory: '/app/feature', isLocked: true, lockReason: 'busy' }]
}

function setup() {
  const list = vi.fn(async (): Promise<GitBranchNavigationSnapshot> => first)
  const navigation = createWorkbenchGitNavigation(list)
  const load = async (...args: Parameters<typeof navigation.read>) => {
    const result = await navigation.read(...args)
    result.publish?.()
    return result.navigation
  }
  return { list, navigation, load }
}

describe('workbench Git navigation', () => {
  it('only reuses a verified project navigation result for an explicit selection', async () => {
    const { list, navigation, load } = setup()
    expect(await load(project, 'selection')).toEqual(first)
    expect(await load({ ...project }, 'selection')).toEqual(first)
    expect(list).toHaveBeenCalledOnce()
    list.mockResolvedValue(locked)
    expect(await load(project)).toEqual(locked)
    expect(await load(project, 'selection')).toEqual(locked)
    expect(list).toHaveBeenCalledTimes(2)
    navigation.forget(project.directory)
    await load(project, 'selection')
    await load({ ...project, id: 'recreated' }, 'selection')
    await load({ ...project, directory: '/another' }, 'selection')
    expect(list).toHaveBeenCalledTimes(5)
  })

  it('uses the exact synchronization inspection without running a second Git read', async () => {
    const { list, navigation, load } = setup()
    await load(project)
    expect(navigation.matches(project, locked)).toBe(false)
    expect(await load(project, locked)).toEqual(locked)
    expect(navigation.matches(project, locked)).toBe(true)
    expect(await load(project, 'selection')).toEqual(locked)
    expect(list).toHaveBeenCalledOnce()
  })

  it('keeps a Git refresh retryable when loading the rest of the workbench fails', async () => {
    const { navigation, load } = setup()
    await load(project)
    // Reading Git succeeds, but the graph or Agent load fails before publication.
    await navigation.read(project, locked)
    expect(navigation.matches(project, locked)).toBe(false)
    await load(project, locked)
    expect(navigation.matches(project, locked)).toBe(true)
  })

  it('invalidates changed Git bindings but not the current workspace marker', async () => {
    const { list, load } = setup()
    const main = project.workspaces[0]!
    const feature = {
      ...main,
      directory: '/app/feature',
      workspaceKind: 'linked-worktree' as const,
      gitBranch: 'feature',
      workspaceId: 'feature',
      isCurrent: false
    }
    const withFeature = { ...project, workspaces: [main, feature] }
    await load(project)
    await load(withFeature, 'selection')
    await load(
      {
        ...project,
        workspaces: [
          { ...main, isCurrent: false },
          { ...feature, isCurrent: true }
        ]
      },
      'selection'
    )
    expect(list).toHaveBeenCalledTimes(2)
    await load({ ...project, workspaces: [{ ...main, gitBranch: 'other' }, feature] }, 'selection')
    expect(list).toHaveBeenCalledTimes(3)
  })

  it('detects navigation-only changes and never lets an older result replace a fresh inspection', async () => {
    const { list, navigation, load } = setup()
    const stale = createDeferred<GitBranchNavigationSnapshot>()
    list.mockReturnValueOnce(stale.promise).mockResolvedValue(locked)
    const slow = load(project)
    await load(project)
    stale.resolve(first)
    await slow
    expect(navigation.matches(project, first)).toBe(false)
    expect(navigation.matches(project, locked)).toBe(true)
    expect(await load(project, 'selection')).toEqual(locked)
    const pending = createDeferred<GitBranchNavigationSnapshot>()
    list.mockReturnValueOnce(pending.promise)
    const forgotten = load(project)
    navigation.forget(project.directory)
    pending.resolve(first)
    await forgotten
    expect(navigation.matches(project, first)).toBe(false)
  })

  it('allows a retry after a failed fresh read without replaying the old navigation', async () => {
    const { list, load } = setup()
    await load(project)
    list.mockRejectedValueOnce(new Error('git failed')).mockResolvedValueOnce(locked)
    await expect(load(project)).rejects.toThrow('git failed')
    expect(await load(project, 'selection')).toEqual(locked)
  })
})
