import { GitCliWorkspaceAdapter } from '../../../../src/contexts/project/infrastructure/filesystem/GitCliWorkspaceAdapter'
import {
  isGitRepository,
  runGit
} from '../../../../src/contexts/project/infrastructure/filesystem/GitProcess'
import { createDeferred } from '../../../fixtures/deferred'

vi.mock('../../../../src/contexts/project/infrastructure/filesystem/GitProcess', () => ({
  isGitRepository: vi.fn(),
  runGit: vi.fn()
}))

it('reads independent repository metadata without waiting for the current branch process', async () => {
  const branch = createDeferred<string>()
  const started = createDeferred<void>()
  const directory = process.cwd()
  vi.mocked(isGitRepository).mockResolvedValue(true)
  vi.mocked(runGit).mockImplementation(async (_, args) => {
    if (args.includes('--show-current')) {
      started.resolve()
      return branch.promise
    }
    if (args.includes('--show-toplevel')) return directory
    if (args[0] === 'worktree') return ''
    return 'main\t\n'
  })
  const result = new GitCliWorkspaceAdapter().inspectRepository(directory)
  await started.promise
  const concurrent = vi.mocked(runGit).mock.calls.map(([, args]) => args)
  branch.resolve('main\n')
  expect(await result).toMatchObject({
    currentBranch: 'main',
    branches: [{ name: 'main', isCurrent: true }]
  })
  expect(concurrent).toContainEqual(expect.arrayContaining(['worktree', 'list']))
  expect(concurrent).toContainEqual(expect.arrayContaining(['--show-toplevel']))
  expect(concurrent).toContainEqual(expect.arrayContaining([expect.stringMatching(/^--format=/)]))
})
