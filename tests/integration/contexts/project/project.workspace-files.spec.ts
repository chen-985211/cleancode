import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BrowseWorkspaceFiles } from '../../../../src/contexts/project/application/use-cases/BrowseWorkspaceFiles'
import { FileSystemWorkspaceFiles } from '../../../../src/contexts/project/infrastructure/filesystem/FileSystemWorkspaceFiles'

describe('read-only workspace files', () => {
  let root: string
  let linked: string
  let files: BrowseWorkspaceFiles
  let scope: { projectDirectory: string; workspaceId: string }
  let selected: string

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
      new FileSystemWorkspaceFiles()
    )
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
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
      text: 'export const 你好 = 1\n'
    })
    for (const workspaceId of ['linked', 'main']) {
      selected = workspaceId
      await expect(files.read({ ...scope, workspaceId, path: 'readme.txt' })).resolves.toEqual({
        kind: 'text',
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
      text: ''
    })
    await expect(files.read({ ...scope, path: 'binary' })).resolves.toEqual({ kind: 'binary' })
    await expect(files.read({ ...scope, path: 'controls' })).resolves.toEqual({ kind: 'binary' })
    await expect(files.read({ ...scope, path: 'large' })).resolves.toEqual({ kind: 'too-large' })
    await expect(files.read({ ...scope, path: 'removed' })).rejects.toMatchObject({
      code: 'WORKSPACE_FILE_UNAVAILABLE'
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
