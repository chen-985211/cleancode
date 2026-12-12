import { classifyGitHistory } from '../../../../src/contexts/project/application/dto/WorkspaceGit'
import { BrowseWorkspaceFiles } from '../../../../src/contexts/project/application/use-cases/BrowseWorkspaceFiles'
import { ProjectWorkspaceTransactionCoordinator } from '../../../../src/contexts/project/application/use-cases/ProjectWorkspaceTransactionCoordinator'
import { Project } from '../../../../src/contexts/project/domain/aggregates/Project'

// The side of the merge is shown before the first parent in this topological order.
const history = [
  { id: 'tip', parents: ['topic', 'side'] },
  { id: 'side', parents: ['base'] },
  { id: 'topic', parents: ['base'] },
  { id: 'base', parents: ['root'] },
  { id: 'root', parents: [] }
]

it.each([
  ['same tip or behind', ['tip'], false, ['main', 'main', 'main', 'main', 'main']],
  ['ahead or diverged', ['base'], false, ['local', 'local', 'local', 'main', 'main']],
  ['merged main', ['side'], false, ['local', 'main', 'local', 'main', 'main']],
  ['two merge bases', ['topic', 'side'], false, ['local', 'main', 'main', 'main', 'main']],
  ['unrelated histories', [], false, ['local', 'local', 'local', 'local', 'local']],
  ['missing origin/main', undefined, false, Array(5).fill('unknown')],
  ['missing ancestors', [], true, Array(5).fill('unknown')],
  ['known shallow ancestry', ['side'], true, ['unknown', 'main', 'unknown', 'main', 'main']]
] as const)(
  'classifies %s consistently across every page break',
  (_, shared, shallow, expected) => {
    for (let split = 1; split <= history.length; split++) {
      const start = shared && { shared, shallow }
      const first = classifyGitHistory(history.slice(0, split), start)
      const second = classifyGitHistory(history.slice(split), first.next)
      expect([...first.commits, ...second.commits].map((commit) => commit.membership)).toEqual(
        expected
      )
    }
  }
)

it('compares the pinned tips once for the selected workspace and pages only the checkout', async () => {
  const directory = '/work/project'
  const project = Project.create({ name: 'project', directory }).toSnapshot()
  const overview = vi.fn()
  const readHistory = vi.fn()
  const files = new BrowseWorkspaceFiles(
    { findByDirectory: async () => project, save: vi.fn() },
    {
      get: async () => ({ currentProjectDirectory: directory, projectDirectories: [directory] }),
      save: vi.fn()
    },
    { list: vi.fn(), watch: vi.fn(), read: vi.fn(), search: vi.fn(), save: vi.fn() },
    { readCheckout: vi.fn() },
    new ProjectWorkspaceTransactionCoordinator(),
    { overview, history: readHistory, diff: vi.fn(), commitFiles: vi.fn() }
  )
  const head = 'a'.repeat(40)
  const originMain = 'b'.repeat(40)
  const target = {
    projectDirectory: directory,
    workspaceId: project.workspaces[0].workspaceId,
    head,
    originMain
  }
  await files.history({ ...target, skip: 0 })
  await files.history({ ...target, skip: 50 })
  expect(readHistory).toHaveBeenNthCalledWith(1, directory, head, 0, originMain)
  expect(readHistory).toHaveBeenNthCalledWith(2, directory, head, 50, undefined)
  expect(overview).not.toHaveBeenCalled()
})
