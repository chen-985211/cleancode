import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type {
  WorkspaceGitChange,
  WorkspaceGitComparison
} from '../../../../src/contexts/project/application/dto/WorkspaceGit'
import { runGit } from '../../../../src/contexts/project/infrastructure/filesystem/GitProcess'
import { GitWorkspaceReader } from '../../../../src/contexts/project/infrastructure/filesystem/GitWorkspaceReader'

describe('workspace Git review', () => {
  const reader = new GitWorkspaceReader()
  let root: string
  let repository: string
  const git = (args: string[]) => runGit(repository, args)
  const diff = (comparison: WorkspaceGitComparison, change: WorkspaceGitChange) =>
    reader.diff(repository, { comparison, change })

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'git-review-'))
    repository = join(root, 'repo')
    await mkdir(repository)
    await git(['init', '-b', 'main'])
    await git(['config', 'user.name', 'Review'])
    await git(['config', 'user.email', 'review@example.invalid'])
    await git(['config', 'commit.gpgsign', 'false'])
    await git(['config', 'core.autocrlf', 'false'])
  })
  afterEach(() => rm(root, { recursive: true, force: true }))

  async function commit(subject: string) {
    await git(['commit', '--quiet', '-m', subject])
    return (await git(['rev-parse', 'HEAD'])).trim()
  }

  it('resolves the actual upstream independently from origin/main and ignores missing tracking refs', async () => {
    await git(['remote', 'add', 'origin', pathToFileURL(root).href])
    await git(['commit', '--allow-empty', '-m', 'main'])
    const main = (await git(['rev-parse', 'HEAD'])).trim()
    await git(['update-ref', 'refs/remotes/origin/main', main])
    await expect(reader.overview(repository)).resolves.not.toHaveProperty('upstream')
    await git(['branch', '--set-upstream-to=origin/main'])
    await expect(reader.overview(repository)).resolves.toMatchObject({
      head: main,
      originMain: main,
      upstream: { name: 'origin/main', id: main }
    })
    await git(['checkout', '-b', 'local-topic'])
    await git(['commit', '--allow-empty', '-m', 'published'])
    const published = (await git(['rev-parse', 'HEAD'])).trim()
    await git(['update-ref', 'refs/remotes/origin/review', published])
    await git(['branch', '--set-upstream-to=origin/review'])
    await git(['commit', '--allow-empty', '-m', 'local'])
    await expect(reader.overview(repository)).resolves.toMatchObject({
      originMain: main,
      upstream: { name: 'origin/review', id: published }
    })
    await git(['update-ref', '-d', 'refs/remotes/origin/review'])
    await expect(reader.overview(repository)).resolves.not.toHaveProperty('upstream')
  })

  it('compares the pinned origin/main even after the tracking ref moves and excludes remote-only commits', async () => {
    await writeFile(join(repository, 'file'), 'original')
    await git(['add', '.'])
    const base = await commit('base')
    await git(['checkout', '-b', 'topic'])
    await git(['commit', '--allow-empty', '-m', 'topic'])
    const head = (await git(['rev-parse', 'HEAD'])).trim()
    await git(['update-ref', 'refs/remotes/origin/topic', head])
    await git(['branch', 'origin/main', head])
    await expect(reader.overview(repository)).resolves.not.toHaveProperty('originMain')
    const main = (await git(['commit-tree', 'HEAD^{tree}', '-p', base, '-m', 'advanced'])).trim()
    await git(['update-ref', 'refs/remotes/origin/main', main])
    const nested = join(repository, 'nested')
    await mkdir(nested)
    await expect(reader.overview(nested)).resolves.toMatchObject({ head, originMain: main })
    await git(['update-ref', 'refs/remotes/origin/main', head])
    await expect(reader.overview(repository)).resolves.toMatchObject({ head, originMain: head })
    const page = await reader.history(nested, head, 0, main)
    expect(page.commits.map((commit) => commit.id)).toEqual([head, base])
    expect(page.originMain).toEqual({ id: main, shared: [base], shallow: false })
    await expect(reader.history(repository, head, 0, head)).resolves.toMatchObject({
      originMain: { id: head, shared: [head] }
    })
    await expect(reader.history(repository, head, 0, 'f'.repeat(40))).resolves.not.toHaveProperty(
      'originMain'
    )
  })

  it('reports both common ancestors when neither side of a merge contains the other', async () => {
    await git(['commit', '--allow-empty', '-m', 'base'])
    const create = async (name: string, ...parents: string[]) =>
      (
        await git([
          'commit-tree',
          'HEAD^{tree}',
          ...parents.flatMap((id) => ['-p', id]),
          '-m',
          name
        ])
      ).trim()
    const left = await create('left', 'HEAD')
    const right = await create('right', 'HEAD')
    const head = await create('ours', left, right)
    const main = await create('theirs', right, left)
    const page = await reader.history(repository, head, 0, main)
    expect(page.originMain?.shared.toSorted()).toEqual([left, right].toSorted())
  })

  it('leaves unknown ancestry unclassified when a shallow checkout hides the common parent', async () => {
    await git(['commit', '--allow-empty', '-m', 'base'])
    const base = (await git(['rev-parse', 'HEAD'])).trim()
    await git(['commit', '--allow-empty', '-m', 'topic'])
    const head = (await git(['rev-parse', 'HEAD'])).trim()
    const shallow = join(root, 'limited')
    await git(['branch', 'base', base])
    await git(['clone', '--depth=1', '--no-single-branch', pathToFileURL(repository).href, shallow])
    await expect(reader.history(shallow, head, 0, base)).resolves.toMatchObject({
      originMain: { id: base, shared: [], shallow: true }
    })
  })

  it('isolates an exact path when a directory replaces a file or a file replaces a directory', async () => {
    const folder = '配置[1]'
    await writeFile(join(repository, folder), 'only in the file\n')
    await git(['add', '.'])
    const initial = await commit('file')
    await rm(join(repository, folder))
    await mkdir(join(repository, folder))
    await writeFile(join(repository, folder, 'child.txt'), 'only in the child\n')
    await git(['add', '-A'])
    const selected = { path: folder, status: 'D' as const }
    const expectFileOnly = async (
      comparison: WorkspaceGitComparison,
      change: WorkspaceGitChange
    ) => {
      const result = await diff(comparison, change)
      if (result.kind !== 'patch') throw new Error('Expected a file patch')
      expect(result.text).toContain('only in the file')
      expect(result.text).not.toContain('only in the child')
    }
    await expectFileOnly('staged', selected)
    const replaced = await commit('directory')
    await expectFileOnly({ commit: replaced }, selected)
    await git(['revert', '--no-commit', replaced])
    const added = { path: folder, status: 'A' as const }
    await expectFileOnly('staged', added)
    await expectFileOnly({ commit: await commit('file again') }, added)
    await expectFileOnly({ commit: initial }, added)
  })

  it('keeps both sides of a rename into a formerly occupied path, including in a subdirectory', async () => {
    const directory = join(repository, 'src[0]')
    await mkdir(directory)
    await writeFile(join(directory, '名[1]'), 'retained content\n')
    await git(['add', '.'])
    await commit('original')
    await rename(join(directory, '名[1]'), join(directory, 'temporary'))
    await mkdir(join(directory, '名[1]'))
    await rename(join(directory, 'temporary'), join(directory, '名[1]', 'next'))
    await writeFile(join(directory, '名[1]', 'extra'), 'unrelated content\n')
    await git(['add', '-A'])
    const change = { path: '名[1]/next', previousPath: '名[1]', status: 'R' as const }
    const revision = await commit('move into directory')
    const result = await reader.diff(directory, { comparison: { commit: revision }, change })
    if (result.kind !== 'patch') throw new Error('Expected the renamed file')
    expect(result.text).toContain('\n retained content')
    expect(result.text).not.toContain('unrelated content')
  })

  it.each(['deepen', 'fetch-parent'] as const)(
    'reports an unavailable first parent at a shallow boundary and recovers after %s',
    async (recovery) => {
      await writeFile(join(repository, 'unchanged'), 'same\n')
      await git(['add', '.'])
      const parent = await commit('root')
      await git(['branch', 'parent', parent])
      await writeFile(join(repository, 'changed'), 'new\n')
      await git(['add', '.'])
      const head = await commit('add one file')
      const shallow = join(root, 'shallow')
      await git(['clone', '--depth=1', pathToFileURL(repository).href, shallow])
      const change = { path: 'changed', status: 'A' as const }
      const selection = { comparison: { commit: head }, change }
      const missing = { code: 'WORKSPACE_GIT_HISTORY_INCOMPLETE' }
      await expect(reader.history(shallow, head, 0)).resolves.toMatchObject({
        commits: [{ id: head }]
      })
      await expect(reader.commitFiles(shallow, head)).rejects.toMatchObject(missing)
      await expect(reader.diff(shallow, selection)).rejects.toMatchObject(missing)
      if (recovery === 'deepen') {
        await runGit(shallow, ['fetch', '--deepen=1', 'origin'])
      } else {
        await runGit(shallow, ['fetch', '--depth=1', 'origin', 'parent'])
        expect((await runGit(shallow, ['rev-list', '-1', '--parents', head])).trim()).toBe(head)
      }
      await expect(reader.commitFiles(shallow, head)).resolves.toEqual([change])
      await expect(reader.diff(shallow, selection)).resolves.toMatchObject({
        text: expect.stringContaining('+new')
      })
    }
  )

  it(
    'reads all status records past four MiB while retaining history and both status columns',
    { timeout: 30_000 },
    async () => {
      await writeFile(join(repository, 'seed'), 'content\n')
      await git(['add', '.'])
      const head = await commit('baseline')
      const blob = (await git(['rev-parse', 'HEAD:seed'])).trim()
      const paths = Array.from({ length: 40000 }, (_, i) => 'bulk/' + 'x'.repeat(100) + i)
      execFileSync('git', ['update-index', '--index-info'], {
        cwd: repository,
        env: Object.fromEntries(
          Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_'))
        ),
        input: paths.map((path) => '100644 ' + blob + '\t' + path + '\n').join('')
      })
      const status = await reader.overview(repository)
      if (status.kind !== 'repository') throw new Error('Expected repository status')
      expect(new Set(status.staged.map((change) => change.path))).toEqual(new Set(paths))
      expect(new Set(status.working.map((change) => change.path))).toEqual(new Set(paths))
      expect(status.staged.every((change) => change.status === 'A')).toBe(true)
      expect(status.working.every((change) => change.status === 'D')).toBe(true)
      await expect(reader.history(repository, head, 0)).resolves.toMatchObject({
        commits: [{ id: head }]
      })
      const files = await reader.commitFiles(repository, await commit('bulk changes'))
      expect(new Set(files.map((change) => change.path))).toEqual(new Set(paths))
    }
  )

  it('previews an untracked symlink itself, even if its target is missing or outside the workspace', async () => {
    const outside = join(root, 'outside.txt')
    await writeFile(outside, 'contents outside the workspace')
    const link = join(repository, 'shortcut')
    await symlink(outside, link, 'file')
    const target = await readlink(link)
    const change = { path: 'shortcut', status: '?' as const }
    await expect(reader.overview(repository)).resolves.toMatchObject({ working: [change] })
    const expected = {
      kind: 'patch',
      text: '@@ -0,0 +1,1 @@\n+' + target + '\n\\ No newline at end of file'
    }
    await expect(diff('working', change)).resolves.toEqual(expected)
    await rm(outside)
    await expect(diff('working', change)).resolves.toEqual(expected)
    await symlink(
      root,
      join(repository, 'outside-dir'),
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    await expect(
      diff('working', { path: 'outside-dir/repo/shortcut', status: '?' })
    ).rejects.toMatchObject({ code: 'WORKSPACE_FILE_UNAVAILABLE' })
  })

  it('classifies non-UTF-8 patch bytes before decoding working, staged and committed changes', async () => {
    const path = join(repository, 'accent.txt')
    const change = { path: 'accent.txt', status: 'M' as const }
    await writeFile(path, Buffer.from('café\n', 'latin1'))
    await git(['add', '.'])
    await commit('first spelling')
    await writeFile(path, Buffer.from('cafè\n', 'latin1'))
    await expect(diff('working', change)).resolves.toEqual({ kind: 'binary' })
    await git(['add', '.'])
    await expect(diff('staged', change)).resolves.toEqual({ kind: 'binary' })
    const head = await commit('second spelling')
    await expect(diff({ commit: head }, change)).resolves.toEqual({ kind: 'binary' })
    await writeFile(path, 'valid UTF-8 �\n')
    await git(['add', '.'])
    await commit('UTF-8')
    await writeFile(path, 'different UTF-8 �\n')
    await expect(diff('working', change)).resolves.toMatchObject({
      text: expect.stringContaining('+different UTF-8 �')
    })
  })
})
