import {
  appendFile,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  truncate,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BrowseWorkspaceFiles } from '../../../../src/contexts/project/application/use-cases/BrowseWorkspaceFiles'
import { FileSystemWorkspaceFiles } from '../../../../src/contexts/project/infrastructure/filesystem/FileSystemWorkspaceFiles'
import { GitCliWorkspaceAdapter } from '../../../../src/contexts/project/infrastructure/filesystem/GitCliWorkspaceAdapter'
import { runGit } from '../../../../src/contexts/project/infrastructure/filesystem/GitProcess'
import { ProjectWorkspaceTransactionCoordinator } from '../../../../src/contexts/project/application/use-cases/ProjectWorkspaceTransactionCoordinator'
import { createDeferred } from '../../../fixtures/deferred'
import { pollUntilState } from '../../../support/e2ePolling'
import type { WorkspaceFileChange } from '../../../../src/contexts/project/application/dto/WorkspaceFiles'

describe('workspace files', () => {
  let root: string
  let linked: string
  let files: BrowseWorkspaceFiles
  let scope: { projectDirectory: string; workspaceId: string }
  let selected: string
  let transactions: ProjectWorkspaceTransactionCoordinator

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'cleancode-workspace-files-'))
    linked = join(root, 'linked')
    const projectDirectory = join(root, 'project')
    await mkdir(join(linked, 'src'), { recursive: true })
    await mkdir(projectDirectory)
    await writeFile(join(projectDirectory, 'readme.txt'), 'default')
    await writeFile(join(linked, 'readme.txt'), 'linked')
    await writeFile(join(linked, 'src', 'entry.ts'), 'export const 你好 = 1\n')
    selected = 'linked'
    scope = { projectDirectory, workspaceId: selected }
    await runGit(linked, ['init', '-b', 'feature'])
    transactions = new ProjectWorkspaceTransactionCoordinator()
    files = new BrowseWorkspaceFiles(
      {
        save: vi.fn(),
        findByDirectory: async () => ({
          directory: projectDirectory,
          id: 'project',
          name: 'project',
          workspaces: [
            {
              workspaceId: 'main',
              directory: projectDirectory,
              workspaceKind: 'default',
              displayName: 'main',
              gitBranch: null,
              isCurrent: selected === 'main'
            },
            {
              workspaceId: 'linked',
              directory: linked,
              workspaceKind: 'linked-worktree',
              displayName: 'linked',
              gitBranch: 'feature',
              isCurrent: selected === 'linked'
            }
          ]
        })
      },
      {
        save: vi.fn(),
        get: async () => ({
          currentProjectDirectory: projectDirectory,
          projectDirectories: [projectDirectory]
        })
      },
      new FileSystemWorkspaceFiles(),
      new GitCliWorkspaceAdapter(),
      transactions
    )
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('rejects a draft after an external checkout with identical bytes and an outdated Project snapshot', async () => {
    const target = { ...scope, path: 'readme.txt', gitBranch: 'feature' }
    const preview = await files.read(target)
    if (preview.kind !== 'text') throw new Error('Expected text')
    await runGit(linked, ['add', 'readme.txt'])
    await runGit(linked, [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-m',
      'fixture'
    ])
    await runGit(linked, ['checkout', '-b', 'other'])
    await expect(
      files.save({ ...target, text: 'draft for feature', expectedRevision: preview.revision })
    ).rejects.toMatchObject({ code: 'BRANCH_WORKSPACE_NOT_FOUND' })
    expect(await readFile(join(linked, target.path), 'utf8')).toBe('linked')
  })

  it('ties a detached draft to the commit observed when the text was read', async () => {
    selected = 'main'
    const directory = scope.projectDirectory
    await runGit(directory, ['init', '-b', 'main'])
    await runGit(directory, ['add', 'readme.txt'])
    for (const name of ['first', 'second'])
      await runGit(directory, [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        'commit',
        '--allow-empty',
        '-m',
        name
      ])
    const target = { ...scope, workspaceId: 'main', gitBranch: null, path: 'readme.txt' }
    await runGit(directory, ['checkout', '--detach', 'HEAD~1'])
    const initial = await files.read(target)
    if (initial.kind !== 'text') throw new Error('Expected text')
    await runGit(directory, ['checkout', '--detach', 'main'])
    await expect(
      files.save({
        ...target,
        ...initial,
        expectedRevision: initial.revision,
        text: 'draft for first'
      })
    ).rejects.toMatchObject({ code: 'BRANCH_WORKSPACE_NOT_FOUND' })
    expect(await readFile(join(directory, target.path), 'utf8')).toBe('default')
    await runGit(directory, ['checkout', '--detach', 'main~1'])
    expect(
      (
        await files.save({
          ...target,
          ...initial,
          expectedRevision: initial.revision,
          text: 'draft for first'
        })
      ).kind
    ).toBe('saved')
  })

  it('queues file saves behind a checkout transaction and rechecks scope after it finishes', async () => {
    const target = { ...scope, path: 'readme.txt', gitBranch: 'feature' }
    const preview = await files.read(target)
    if (preview.kind !== 'text') throw new Error('Expected text')
    const gate = createDeferred<void>()
    const checkout = transactions.run(scope.projectDirectory, async () => {
      await gate.promise
      selected = 'main'
    })
    const save = files.save({
      ...target,
      text: 'old workspace',
      expectedRevision: preview.revision
    })
    gate.resolve()
    await checkout
    await expect(save).rejects.toMatchObject({ code: 'BRANCH_WORKSPACE_NOT_FOUND' })
    expect(await readFile(join(linked, target.path), 'utf8')).toBe('linked')
  })

  it('keeps the disk version if an external checkout happens during the save', async () => {
    const target = { ...scope, path: 'readme.txt', gitBranch: 'feature' }
    const preview = await files.read(target)
    if (preview.kind !== 'text') throw new Error('Expected text')
    const save = FileSystemWorkspaceFiles.prototype.save
    using duringWrite = vi.spyOn(FileSystemWorkspaceFiles.prototype, 'save')
    duringWrite.mockImplementationOnce(async function (this: FileSystemWorkspaceFiles, ...args) {
      await runGit(linked, ['checkout', '-b', 'other'])
      return save.apply(this, args)
    })
    await expect(
      files.save({ ...target, text: 'draft for feature', expectedRevision: preview.revision })
    ).rejects.toMatchObject({ code: 'BRANCH_WORKSPACE_NOT_FOUND' })
    expect(await readFile(join(linked, target.path), 'utf8')).toBe('linked')
  })

  it('saves only the observed version in the selected worktree and preserves BOM and permissions', async () => {
    const target = { ...scope, path: 'readme.txt', gitBranch: 'feature' }
    const path = join(linked, target.path)
    await writeFile(path, '\uFEFF原文\r\n')
    await chmod(path, 0o750)
    const initial = await files.read(target)
    if (initial.kind !== 'text') throw new Error('Expected text')
    const writes = await Promise.all(
      ['第一个\r\n', '第二个\r\n'].map((text) =>
        files.save({ ...target, text, expectedRevision: initial.revision })
      )
    )
    const winner = writes.findIndex((result) => result.kind === 'saved')
    expect(writes.filter((result) => result.kind === 'saved')).toHaveLength(1)
    const saved = await files.read(target)
    expect(writes[1 - winner]).toEqual({ kind: 'conflict', current: saved })
    expect(saved.kind === 'text' && saved.revision).not.toBe(initial.revision)
    expect(await readFile(path, 'utf8')).toBe(
      winner === 0 ? '\uFEFF第一个\r\n' : '\uFEFF第二个\r\n'
    )
    if (process.platform !== 'win32') expect((await stat(path)).mode & 0o777).toBe(0o750)
    expect(await readFile(join(scope.projectDirectory, 'readme.txt'), 'utf8')).toBe('default')
    await expect(
      files.save({
        ...target,
        gitBranch: 'old-branch',
        text: '',
        expectedRevision: initial.revision
      })
    ).rejects.toMatchObject({ code: 'BRANCH_WORKSPACE_NOT_FOUND' })
    selected = 'main'
    await expect(
      files.save({ ...target, text: '', expectedRevision: initial.revision })
    ).rejects.toMatchObject({ code: 'BRANCH_WORKSPACE_NOT_FOUND' })
  })

  it('keeps external replacements, missing files and oversized edits intact', async () => {
    const target = { ...scope, path: 'readme.txt', gitBranch: 'feature' }
    const path = join(linked, target.path)
    const initial = await files.read(target)
    if (initial.kind !== 'text') throw new Error('Expected text')
    const save = (text: string) =>
      files.save({ ...target, text, expectedRevision: initial.revision })
    await expect(save('大'.repeat(200000))).rejects.toMatchObject({
      code: 'WORKSPACE_FILE_EDIT_TOO_LARGE'
    })
    expect(await readFile(path, 'utf8')).toBe('linked')
    await writeFile(path, Buffer.from([0, 255]))
    await expect(save('draft')).resolves.toEqual({ kind: 'conflict', current: { kind: 'binary' } })
    expect(await readFile(path)).toEqual(Buffer.from([0, 255]))
    await rm(path)
    await expect(save('draft')).rejects.toMatchObject({ code: 'WORKSPACE_FILE_UNAVAILABLE' })
    await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' })
    await symlink(join(scope.projectDirectory, 'readme.txt'), path)
    await expect(save('draft')).rejects.toMatchObject({ code: 'WORKSPACE_FILE_UNAVAILABLE' })
    expect(await readFile(join(scope.projectDirectory, 'readme.txt'), 'utf8')).toBe('default')
  })

  it('observes changes under searched directories and follows atomic saves in a linked workspace', async () => {
    const observed: (readonly WorkspaceFileChange[] | null)[] = []
    const stop = await files.watch(scope, (changes) => {
      observed.push(changes)
    })
    const waitForNewFileChange = async (operation: string) => {
      await pollUntilState({
        description: `file observer to report ${operation} of src/new.ts`,
        observe: () => observed,
        accept: (batches) =>
          batches.some(
            (batch) =>
              !batch ||
              batch.some(
                (change) =>
                  change.path === 'src/new.ts' ||
                  (change.kind === 'entries' && change.path === 'src')
              )
          ),
        timeoutMs: 4000
      })
      observed.length = 0
    }
    try {
      await files.search({ ...scope, query: 'new' })
      // macOS can return from fs.watch before the directory starts delivering events.
      const probe = 'src/watch-ready.txt'
      await pollUntilState({
        description: 'native watch to deliver a probe from the searched directory',
        observe: async () => {
          await appendFile(join(linked, probe), '.')
          return observed
        },
        accept: (batches) =>
          batches.some((batch) => batch?.some((change) => change.path === probe)),
        timeoutMs: 4000
      })
      observed.length = 0
      await writeFile(join(linked, 'src', 'new.ts'), 'first')
      await waitForNewFileChange('creation')
      await expect(files.search({ ...scope, query: 'new' })).resolves.toMatchObject({
        paths: ['src/new.ts']
      })
      await writeFile(join(linked, 'src', 'temp.ts'), 'replacement')
      await rename(join(linked, 'src', 'temp.ts'), join(linked, 'src', 'new.ts'))
      await waitForNewFileChange('atomic replacement')
      await expect(files.read({ ...scope, path: 'src/new.ts' })).resolves.toMatchObject({
        text: 'replacement'
      })
      await rm(join(linked, 'src', 'new.ts'))
      await waitForNewFileChange('deletion')
      await expect(files.search({ ...scope, query: 'new' })).resolves.toMatchObject({ paths: [] })
    } finally {
      stop()
    }
    selected = 'main'
    await expect(files.watch(scope, vi.fn())).rejects.toMatchObject({
      code: 'BRANCH_WORKSPACE_NOT_FOUND'
    })
  })

  it('lists one directory, finds unopened descendants and reads the selected physical workspace', async () => {
    await expect(files.list({ ...scope, path: '' })).resolves.toEqual([
      { path: 'src', kind: 'directory' },
      { path: 'readme.txt', kind: 'file' }
    ])
    await expect(files.search({ ...scope, query: 'ENTRY' })).resolves.toEqual({
      paths: ['src/entry.ts'],
      truncated: false
    })
    await expect(files.read({ ...scope, path: 'src/entry.ts' })).resolves.toEqual({
      kind: 'text',
      revision: expect.stringMatching(/^[0-9a-f]{64}$/),
      text: 'export const 你好 = 1\n'
    })
    for (const workspaceId of ['linked', 'main']) {
      selected = workspaceId
      await expect(files.read({ ...scope, workspaceId, path: 'readme.txt' })).resolves.toEqual({
        kind: 'text',
        revision: expect.stringMatching(/^[0-9a-f]{64}$/),
        text: workspaceId === 'main' ? 'default' : 'linked'
      })
    }
    await expect(files.read({ ...scope, path: 'readme.txt' })).rejects.toMatchObject({
      code: 'BRANCH_WORKSPACE_NOT_FOUND'
    })
    await expect(files.list({ ...scope, projectDirectory: root, path: '' })).rejects.toMatchObject({
      code: 'PROJECT_NOT_REMEMBERED'
    })
  })

  it('classifies empty, binary and oversized files, and reports missing files', async () => {
    await writeFile(join(linked, 'empty'), '')
    await writeFile(join(linked, 'binary'), Buffer.from([0, 255, 1]))
    await writeFile(join(linked, 'controls'), Buffer.from([1, 2, 3]))
    await writeFile(join(linked, 'large'), Buffer.alloc(512 * 1024 + 1, 65))
    await expect(files.read({ ...scope, path: 'empty' })).resolves.toEqual({
      kind: 'text',
      revision: expect.stringMatching(/^[0-9a-f]{64}$/),
      text: ''
    })
    await expect(files.read({ ...scope, path: 'binary' })).resolves.toEqual({ kind: 'binary' })
    await expect(files.read({ ...scope, path: 'controls' })).resolves.toEqual({ kind: 'binary' })
    await expect(files.read({ ...scope, path: 'large' })).resolves.toEqual({ kind: 'too-large' })
    await expect(files.read({ ...scope, path: 'removed' })).rejects.toMatchObject({
      code: 'WORKSPACE_FILE_UNAVAILABLE'
    })
  })

  it.each([
    ['photo.png', 'image/png', '89504e470d0a1a0a'],
    ['photo.jpeg', 'image/jpeg', 'ffd8ffe0'],
    ['motion.gif', 'image/gif', '474946383961'],
    ['photo.webp', 'image/webp', '524946460c00000057454250'],
    ['photo.avif', 'image/avif', '000000186674797061766966'],
    ['compatible.avif', 'image/avif', '00000018667479706d6966310000000061766966'],
    ['icon.ico', 'image/x-icon', '000001000100'],
    ['photo.bmp', 'image/bmp', '424d360000000000000036000000'],
    ['renamed.txt', 'application/pdf', '255044462d312e370a']
  ])('previews the exact bytes of %s and keeps them read-only', async (path, mimeType, hex) => {
    const content = Buffer.concat([Buffer.from(hex, 'hex'), Buffer.alloc(540 * 1024, 65)])
    await writeFile(join(linked, path), content)
    const target = { ...scope, gitBranch: 'feature', path }
    const media = await files.read(target)
    expect(media.kind).toBe('media')
    if (media.kind !== 'media') throw new Error('Expected media')
    expect(media.mimeType).toBe(mimeType)
    expect(Buffer.from(media.bytes).equals(content)).toBe(true)
    expect(
      await files.save({ ...target, text: 'replace', expectedRevision: media.revision })
    ).toMatchObject({ kind: 'conflict' })
    expect((await readFile(join(linked, path))).equals(content)).toBe(true)
  })

  it('applies the media limit separately and keeps small SVG files editable', async () => {
    const target = { ...scope, path: 'art.svg' }
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>'
    await writeFile(join(linked, target.path), svg)
    await expect(files.read(target)).resolves.toMatchObject({ kind: 'text', text: svg })
    await writeFile(join(linked, target.path), svg.padEnd(513 * 1024))
    await expect(files.read(target)).resolves.toMatchObject({
      kind: 'media',
      mimeType: 'image/svg+xml'
    })
    await truncate(join(linked, target.path), 32 * 1024 * 1024 + 1)
    await expect(files.read(target)).resolves.toEqual({ kind: 'too-large', limitMiB: 32 })
  })

  it('keeps a small ASCII PDF intact when it replaces an open text draft', async () => {
    const target = { ...scope, gitBranch: 'feature', path: 'readme.txt' }
    const old = await files.read(target)
    if (old.kind !== 'text') throw new Error('Expected the original text')
    const pdf = '%PDF-1.4\n%%EOF\n'
    await writeFile(join(linked, target.path), pdf)
    await expect(files.read(target)).resolves.toMatchObject({
      kind: 'media',
      mimeType: 'application/pdf'
    })
    await expect(
      files.save({ ...target, expectedRevision: old.revision, text: 'my draft' })
    ).resolves.toMatchObject({ kind: 'conflict' })
    expect(await readFile(join(linked, target.path), 'utf8')).toBe(pdf)
  })

  it('stops directory traversal when a search is cancelled', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(files.search({ ...scope, query: 'entry' }, controller.signal)).resolves.toEqual({
      paths: [],
      truncated: false
    })
  })

  it('keeps listings, searches and reads inside the workspace', async () => {
    const outside = join(root, 'other')
    await mkdir(outside)
    await writeFile(join(outside, 'outside.txt'), 'elsewhere')
    await symlink(
      outside,
      join(linked, 'shortcut'),
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    await expect(files.list({ ...scope, path: '' })).resolves.not.toContainEqual({
      path: 'shortcut',
      kind: 'directory'
    })
    await expect(files.search({ ...scope, query: 'outside' })).resolves.toEqual({
      paths: [],
      truncated: false
    })
    await expect(files.list({ ...scope, path: 'shortcut' })).rejects.toMatchObject({
      code: 'WORKSPACE_FILE_UNAVAILABLE'
    })
    await expect(files.read({ ...scope, path: 'shortcut/outside.txt' })).rejects.toMatchObject({
      code: 'WORKSPACE_FILE_UNAVAILABLE'
    })
  })

  it('bounds broad searches while keeping dependency files available in the directory browser', async () => {
    await mkdir(join(linked, 'node_modules'))
    await writeFile(join(linked, 'node_modules', 'dependency.txt'), 'installed')
    await Promise.all(
      Array.from({ length: 151 }, (_, i) => writeFile(join(linked, 'src', i + '.txt'), ''))
    )
    await expect(files.search({ ...scope, query: 'dependency' })).resolves.toEqual({
      paths: [],
      truncated: false
    })
    await expect(files.list({ ...scope, path: 'node_modules' })).resolves.toEqual([
      { path: 'node_modules/dependency.txt', kind: 'file' }
    ])
    const results = await files.search({ ...scope, query: 'src/' })
    expect(results.paths).toHaveLength(150)
    expect(results.truncated).toBe(true)
  })
})
