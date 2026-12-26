import { mkdir, symlink } from 'node:fs/promises'
import { FileSystemBranchWorkspaceDirectoryResolver } from '../../../../src/contexts/project/infrastructure/filesystem/FileSystemBranchWorkspaceDirectoryResolver'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileSystemWorkspaceInitializationRepository } from '../../../../src/contexts/project/infrastructure/filesystem/FileSystemWorkspaceInitializationRepository'
import { WorkspaceInitialization } from '../../../../src/contexts/project/domain/aggregates/WorkspaceInitialization'

describe('workspace initialization persistence', () => {
  let directory: string
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'cleancode-initialization-'))
  })
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('preserves legacy and saved branch prefixes separately for each project', async () => {
    const path = join(directory, 'prefs.json')
    const open = () => new FileSystemWorkspaceInitializationRepository(path)
    const original = {
      agents: [],
      templates: [],
      creation: { location: 'home', base: 'local', prefix: 'team/', files: [] }
    } as const
    await open().saveDefaults('a', original)
    expect((await open().getDefaults('a')).creation).toMatchObject({
      prefix: 'team/',
      customPrefixes: ['team/']
    })
    const changed = {
      ...original,
      creation: { ...original.creation, prefix: 'refactor/', customPrefixes: ['team/', 'dev/'] }
    }
    await open().saveDefaults('a', changed)
    await open().saveDefaults('b', {
      ...original,
      creation: { ...original.creation, prefix: 'ops/' }
    })
    expect(await open().getDefaults('a')).toEqual(changed)
    expect((await open().getDefaults('b')).creation?.customPrefixes).toEqual(['ops/'])
  })

  it('persists per-project creation settings and copies only regular files without replacing conflicts', async () => {
    const source = join(directory, 'project'),
      dest = join(directory, 'new')
    await mkdir(join(source, 'dev'), { recursive: true })
    await mkdir(dest)
    const files = ['dev/settings']
    const defaults = {
      agents: [],
      templates: [],
      creation: { location: 'home', base: 'local', prefix: 'feat/', files }
    } as const
    const path = join(directory, 'prefs.json')
    await new FileSystemWorkspaceInitializationRepository(path).saveDefaults('a', defaults)
    const repo = new FileSystemWorkspaceInitializationRepository(path)
    expect(await repo.getDefaults('a')).toEqual(defaults)
    expect(await repo.getDefaults('b')).toEqual({ agents: [], templates: [] })
    const fs = new FileSystemBranchWorkspaceDirectoryResolver()
    const input = { projectDirectory: source, branchName: 'feat/demo' }
    expect(fs.resolveBranchWorkspaceDirectory({ ...input, location: 'home' })).not.toBe(
      fs.resolveBranchWorkspaceDirectory(input)
    )
    await writeFile(join(source, files[0]), 'original')
    const copy = () => fs.copyWorkspaceFiles(source, dest, files)
    await copy()
    await copy()
    const copied = join(dest, files[0])
    expect(await readFile(copied, 'utf8')).toBe('original')
    await writeFile(copied, 'edited')
    await expect(copy()).rejects.toMatchObject({ code: 'WORKSPACE_COPY_FAILED' })
    expect(await readFile(copied, 'utf8')).toBe('edited')
    await rm(join(dest, 'dev'), { recursive: true })
    await symlink(source, join(dest, 'dev'), 'junction')
    await expect(copy()).rejects.toThrow()
    await expect(fs.copyWorkspaceFiles(source, dest, ['missing'])).rejects.toThrow()
  })
  it('restores automatic cleanup receipts without changing successful object identities', async () => {
    const path = join(directory, 'initialization.json')
    const repository = new FileSystemWorkspaceInitializationRepository(path)
    const operation = WorkspaceInitialization.create({
      id: 'cleaned',
      projectId: 'project',
      projectDirectory: directory,
      workspaceId: 'workspace',
      workspaceDirectory: directory,
      branchName: 'feature',
      mode: 'new-workspace',
      defaults: {
        templates: [{ templateId: 'deleted', runAfterPlacement: true }],
        agents: [{ providerId: 'provider', count: 1 }]
      }
    })
    operation.activate()
    const [template, agent] = operation.toSnapshot().items
    operation.created(agent.id, { objectIds: ['existing-agent'], executionTarget: null })
    operation.discardUnavailableTemplate(template.id, 'BLOCK_TEMPLATE_NOT_FOUND')
    await repository.save(operation.toSnapshot())
    const restored = await new FileSystemWorkspaceInitializationRepository(path).find('cleaned')
    expect(restored).toMatchObject({
      stage: 'complete',
      items: [
        {
          id: template.id,
          status: 'skipped',
          runStatus: 'disabled',
          errorCode: 'BLOCK_TEMPLATE_NOT_FOUND'
        },
        { id: agent.id, status: 'created', result: { objectIds: ['existing-agent'] } }
      ]
    })
  })

  it('freezes selected templates in the request independently of later project defaults', async () => {
    const path = join(directory, 'initialization.json')
    const repository = new FileSystemWorkspaceInitializationRepository(path)
    const defaults = {
      agents: [],
      templates: [
        { templateId: 'legacy', runAfterPlacement: true },
        { templateId: 'selected', runAfterPlacement: false, addToQuickExecution: true }
      ]
    }
    await repository.saveDefaults('project', defaults)
    const reopened = new FileSystemWorkspaceInitializationRepository(path)
    expect(await reopened.getDefaults('project')).toEqual(defaults)
    const request = WorkspaceInitialization.create({
      id: 'request',
      projectId: 'project',
      projectDirectory: directory,
      workspaceId: 'workspace',
      workspaceDirectory: directory,
      branchName: null,
      mode: 'empty-canvas',
      defaults: await reopened.getDefaults('project')
    })
    await reopened.save(request.toSnapshot())
    await reopened.saveDefaults('project', { agents: [], templates: [] })
    const items = (await repository.find('request'))!.items
    expect(items.map((item) => Boolean(item.addToQuickExecution))).toEqual([false, true])
    expect(items.map((item) => item.runStatus)).toEqual(['pending', 'disabled'])
  })

  it('persists a verified rebind before content is created and forbids later identity changes', async () => {
    const repository = new FileSystemWorkspaceInitializationRepository(
      join(directory, 'initialization.json')
    )
    const operation = WorkspaceInitialization.create({
      id: 'interrupted',
      projectId: 'project',
      projectDirectory: directory,
      workspaceId: 'reserved',
      workspaceDirectory: join(directory, 'worktree'),
      branchName: 'feature',
      mode: 'new-workspace',
      defaults: { templates: [], agents: [{ providerId: 'provider', count: 1 }] }
    })
    operation.confirmWorktreeCreated()
    await repository.save(operation.toSnapshot())
    operation.rebindDiscoveredWorkspace('discovered')
    await repository.save(operation.toSnapshot())
    expect(await repository.find('interrupted')).toMatchObject({
      workspaceId: 'discovered',
      requiresEmptyCanvas: true
    })
    operation.activate()
    await repository.save(operation.toSnapshot())
    await expect(
      repository.save({ ...operation.toSnapshot(), workspaceId: 'another' })
    ).rejects.toMatchObject({ code: 'WORKSPACE_INITIALIZATION_SCOPE_STALE' })
  })

  it('preserves concurrent project defaults and operation progress across repository instances', async () => {
    const path = join(directory, 'initialization.json')
    const repository = new FileSystemWorkspaceInitializationRepository(path)
    const operation = WorkspaceInitialization.create({
      id: 'request',
      projectId: 'project',
      projectDirectory: directory,
      workspaceId: 'workspace',
      workspaceDirectory: directory,
      branchName: null,
      mode: 'empty-canvas',
      defaults: { templates: [], agents: [{ providerId: 'provider', count: 1 }] }
    })
    await Promise.all([
      repository.saveDefaults('project', {
        templates: [],
        agents: [{ providerId: 'provider', count: 1 }]
      }),
      new FileSystemWorkspaceInitializationRepository(path).saveDefaults('other', {
        templates: [],
        agents: [{ providerId: 'other-provider', count: 1 }]
      }),
      repository.save(operation.toSnapshot())
    ])
    const reopened = new FileSystemWorkspaceInitializationRepository(path)
    expect(await reopened.getDefaults('project')).toEqual({
      templates: [],
      agents: [{ providerId: 'provider', count: 1 }]
    })
    expect(await reopened.getDefaults('other')).toEqual({
      templates: [],
      agents: [{ providerId: 'other-provider', count: 1 }]
    })
    expect(await reopened.find('request')).toEqual(operation.toSnapshot())
    operation.cancel()
    await reopened.save(operation.toSnapshot())
    const stale = { ...operation.toSnapshot(), stage: 'ready' as const }
    await expect(repository.save(stale)).rejects.toMatchObject({
      code: 'WORKSPACE_INITIALIZATION_SCOPE_STALE'
    })
    expect((await reopened.find('request'))?.stage).toBe('cancelled')
  })

  it('reads legacy defaults without rewriting and preserves existing initialization identities on upgrade', async () => {
    const path = join(directory, 'initialization.json')
    const repository = new FileSystemWorkspaceInitializationRepository(path)
    const operation = WorkspaceInitialization.create({
      id: 'legacy',
      projectId: 'project',
      projectDirectory: directory,
      workspaceId: 'workspace',
      workspaceDirectory: directory,
      branchName: null,
      mode: 'empty-canvas',
      defaults: { templates: [], agents: [{ providerId: 'codex', count: 1 }] }
    }).toSnapshot()
    const legacy = {
      ...operation,
      items: operation.items.map((item) => ({ ...item, id: 'legacy:agent' }))
    }
    const source = JSON.stringify({
      version: 1,
      defaults: [
        {
          projectId: 'project',
          value: {
            templates: [],
            providerId: 'codex'
          }
        }
      ],
      operations: [legacy]
    })
    await writeFile(path, source)
    expect(await repository.getDefaults('project')).toEqual({
      templates: [],
      agents: [{ providerId: 'codex', count: 1 }]
    })
    expect(await readFile(path, 'utf8')).toBe(source)
    await repository.saveDefaults('other', {
      templates: [],
      agents: [{ providerId: 'codex', count: 2 }]
    })
    expect(JSON.parse(await readFile(path, 'utf8')).version).toBe(2)
    expect(await repository.find('legacy')).toEqual(legacy)
    expect(await repository.getDefaults('project')).toEqual({
      templates: [],
      agents: [{ providerId: 'codex', count: 1 }]
    })
    expect(await repository.getDefaults('other')).toEqual({
      templates: [],
      agents: [{ providerId: 'codex', count: 2 }]
    })
  })

  it('keeps corrupt or unsupported data intact instead of silently enabling defaults', async () => {
    const path = join(directory, 'initialization.json')
    const source = '{"version":900,"defaults":[],"operations":[]}'
    await writeFile(path, source)
    const repository = new FileSystemWorkspaceInitializationRepository(path)
    await expect(repository.getDefaults('project')).rejects.toMatchObject({
      code: 'WORKSPACE_INITIALIZATION_INVALID'
    })
    expect(await readFile(path, 'utf8')).toBe(source)
  })
})
