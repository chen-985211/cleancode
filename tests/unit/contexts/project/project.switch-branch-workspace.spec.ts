import { SwitchBranchWorkspaceUseCase } from '../../../../src/contexts/project/application/use-cases/SwitchBranchWorkspaceUseCase'
import type { Project } from '../../../../src/contexts/project/domain/aggregates/Project'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'

describe('explicit workspace selection', () => {
  const directory = '/tmp/active'
  const { project } = createWorkbenchSnapshot(directory, 'active', { gitBranch: 'main' })
  const snapshot = {
    ...project,
    workspaces: [
      ...project.workspaces,
      {
        ...project.workspaces[0]!,
        workspaceId: 'feature',
        workspaceKind: 'linked-worktree' as const,
        displayName: 'feature',
        gitBranch: 'feature',
        directory: directory + '-feature',
        isCurrent: false
      }
    ]
  }
  it('reads authoritative state on every switch and only writes a changed selection', async () => {
    const findByDirectory = vi.fn().mockResolvedValue(snapshot)
    const save = vi.fn(async (selected: Project) => {
      findByDirectory.mockResolvedValue(selected.toSnapshot())
    })
    const select = new SwitchBranchWorkspaceUseCase({ findByDirectory, save })
    const switchTo = (workspaceId: string) =>
      select.execute({ projectDirectory: directory, workspaceId })

    expect(await switchTo('main')).toEqual(snapshot)
    expect(save).not.toHaveBeenCalled()
    const changed = await switchTo('feature')
    expect(changed.workspaces.map((workspace) => workspace.isCurrent)).toEqual([false, true])
    expect(await switchTo('feature')).toEqual(changed)
    expect(save).toHaveBeenCalledOnce()
    await expect(switchTo('removed')).rejects.toThrow()
    expect(save).toHaveBeenCalledOnce()
    expect(findByDirectory).toHaveBeenCalledTimes(4)
  })
})
