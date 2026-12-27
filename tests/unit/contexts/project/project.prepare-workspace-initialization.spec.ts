import { createExpectedAppError } from '../../../../src/shared-kernel/application/errors/AppError'
import { InitializeWorkspaceContentUseCase } from '../../../../src/contexts/project/application/use-cases/InitializeWorkspaceContentUseCase'
import { PrepareWorkspaceInitializationUseCase } from '../../../../src/contexts/project/application/use-cases/PrepareWorkspaceInitializationUseCase'
import { CreateBranchWorkspaceUseCase } from '../../../../src/contexts/project/application/use-cases/CreateBranchWorkspaceUseCase'
import { ProjectWorkspaceTransactionCoordinator } from '../../../../src/contexts/project/application/use-cases/ProjectWorkspaceTransactionCoordinator'
import { Project } from '../../../../src/contexts/project/domain/aggregates/Project'
import { ProjectRegistry } from '../../../../src/contexts/project/domain/aggregates/ProjectRegistry'
import { ForgetProjectUseCase } from '../../../../src/contexts/project/application/use-cases/ForgetProjectUseCase'
import { createDeferred } from '../../../fixtures/deferred'
import type {
  WorkspaceDefaults,
  WorkspaceInitializationSnapshot
} from '../../../../src/contexts/project/application/dto/WorkspaceInitializationDetails'
import type { WorkspaceInitializationRepository } from '../../../../src/contexts/project/application/ports/WorkspaceInitializationRepository'
import type {
  GitRepositoryInspection,
  GitWorkspacePort
} from '../../../../src/contexts/project/application/ports/GitWorkspacePort'

const defaults: WorkspaceDefaults = {
  templates: [{ templateId: 'dev', runAfterPlacement: false }],
  agents: [{ providerId: 'provider', count: 1 }]
}

describe('prepare workspace initialization', () => {
  it('retries only the frozen file set after a copy failure without creating another branch', async () => {
    const f = fixture()
    const creation = {
      location: 'home',
      base: 'local',
      prefix: 'task/',
      files: ['config/local.ini']
    } as const
    await f.prepare.saveDefaults('/project', { ...defaults, creation })
    expect(await f.prepare.listBaseBranches('/project')).toMatchObject({ prefix: 'task/' })
    const cmd = { projectDirectory: '/project', branchName: 'task/example', requestId: 'copy' }
    f.directories.copyWorkspaceFiles.mockRejectedValueOnce(new Error('busy'))
    await expect(f.prepare.create(cmd)).rejects.toThrow('busy')
    await f.prepare.saveDefaults('/project', defaults)
    await f.prepare.create(cmd)
    expect(f.git.createBranchWorktree).toHaveBeenCalledTimes(1)
    expect(f.directories.copyWorkspaceFiles).toHaveBeenLastCalledWith(
      '/project',
      '/worktrees/task/example',
      creation.files
    )
    expect(f.directories.copyWorkspaceFiles).toHaveBeenCalledTimes(2)
  })

  it('retries the frozen copy before a notification can place or launch content', async () => {
    const f = fixture()
    const creation = { location: 'home', base: 'local', prefix: '', files: ['.env'] } as const
    await f.prepare.saveDefaults('/project', {
      creation,
      templates: [{ templateId: 'dev', runAfterPlacement: true }],
      agents: []
    })
    const copy = f.directories.copyWorkspaceFiles
    copy.mockRejectedValueOnce(new Error('busy')).mockRejectedValueOnce(new Error('busy'))
    await expect(
      f.prepare.create({ projectDirectory: '/project', branchName: 'feature', requestId: 'copy' })
    ).rejects.toThrow('busy')
    const pending = f.records.get('copy')!
    await f.prepare.saveDefaults('/project', defaults)
    const command = {
      initializationId: pending.id,
      projectId: pending.projectId,
      workspaceId: pending.workspaceId,
      positions: [{ itemId: pending.items[0].id, x: 0, y: 0 }]
    }
    f.content.createTemplate.mockResolvedValue({
      objectIds: ['terminal'],
      executionTarget: { type: 'block-set', blockIds: ['terminal'] }
    })
    f.content.run.mockResolvedValue('run')
    await expect(f.initialize.execute(command)).rejects.toThrow('busy')
    expect(f.records.get('copy')).toEqual(pending)
    expect(f.content.createTemplate).not.toHaveBeenCalled()
    expect(f.content.run).not.toHaveBeenCalled()
    await f.initialize.execute(command)
    await f.initialize.execute(command)
    expect(copy).toHaveBeenCalledTimes(3)
    expect(copy).toHaveBeenLastCalledWith('/project', pending.workspaceDirectory, ['.env'])
    expect(f.git.createBranchWorktree).toHaveBeenCalledOnce()
    expect(f.content.createTemplate).toHaveBeenCalledOnce()
    expect(f.content.run).toHaveBeenCalledOnce()
  })

  it.each(['forgotten', 'reopened', 'replaced'] as const)(
    'abandons a creation when the project was %s during the remote fetch',
    async (change) => {
      const f = fixture()
      const fetching = createDeferred<void>()
      const commit = createDeferred<string>()
      f.baseBranches.resolve.mockImplementationOnce(() => {
        fetching.resolve()
        return commit.promise
      })
      const pending = f.prepare.create({
        projectDirectory: '/project',
        branchName: 'topic',
        baseBranch: 'refs/remotes/origin/main',
        requestId: 'late-fetch'
      })
      await fetching.promise
      if (change === 'replaced') {
        await f.projects.save(
          Project.create({ id: 'another-project', name: 'Replacement', directory: '/project' })
        )
      } else {
        await new ForgetProjectUseCase(f.registry, undefined, f.transactions).execute({
          directory: '/project'
        })
        await f.prepare.cancel('/project')
        if (change === 'reopened')
          await f.registry.save(ProjectRegistry.empty().rememberProject('/project'))
      }
      commit.resolve('a'.repeat(40))
      await expect(pending).rejects.toMatchObject({
        code:
          change === 'forgotten' ? 'PROJECT_NOT_REMEMBERED' : 'WORKSPACE_INITIALIZATION_SCOPE_STALE'
      })
      expect(f.records.size).toBe(0)
      expect(f.content.prepareTemplate).not.toHaveBeenCalled()
      expect(f.git.createBranchWorktree).not.toHaveBeenCalled()
    }
  )
  it('loads the registered workspace by identity when a retry finds the original branch elsewhere', async () => {
    const f = fixture()
    const command = {
      projectDirectory: '/project',
      branchName: 'feature',
      requestId: 'reload',
      baseBranch: 'refs/heads/main',
      selectWorkspace: false
    }
    await f.prepare.create(command)
    const target = f.records.get('reload')!
    const synchronized = Project.fromSnapshot(f.project()).syncGitBranchWorkspaces({
      mainDirectory: '/project',
      mainGitBranch: 'feature',
      worktrees: [{ branchName: 'renamed', directory: target.workspaceDirectory }]
    })
    await f.projects.save(synchronized)

    const loaded = await f.prepare.create(command)
    expect(loaded.workspaces.find((item) => item.isCurrent)).toMatchObject({
      workspaceId: target.workspaceId,
      gitBranch: 'renamed'
    })
    expect(f.project().workspaces.find((item) => item.isCurrent)?.workspaceId).toBe('main')
    expect(f.git.createBranchWorktree).toHaveBeenCalledOnce()
  })
  it.each(['new', 'retry', 'recovered', 'discovered'] as const)(
    'preserves the selected workspace during background %s creation',
    async (path) => {
      const f = fixture()
      const command = {
        projectDirectory: '/project',
        branchName: 'issue/42',
        requestId: 'background',
        selectWorkspace: false,
        issue: {
          id: 'I_42',
          repository: 'owner/repo',
          number: 42,
          title: 'Task',
          url: 'https://github.com/owner/repo/issues/42'
        }
      }
      if (path === 'retry') await f.prepare.create(command)
      if (path === 'recovered' || path === 'discovered') {
        f.projects.save.mockRejectedValueOnce(new Error('Disk unavailable'))
        await expect(f.prepare.create(command)).rejects.toThrow('Disk unavailable')
      }
      if (path === 'discovered') {
        await f.projects.save(
          Project.fromSnapshot(f.project()).addLinkedWorktreeWorkspace({
            workspaceId: 'discovered',
            displayName: command.branchName,
            gitBranch: command.branchName,
            directory: '/worktrees/issue/42'
          })
        )
      }
      // The latest user selection must win, including recovery after a failed save.
      await f.projects.save(Project.fromSnapshot(f.project()).switchCurrentWorkspace('main'))
      await f.prepare.create(command)
      const saved = f.project()
      expect(
        saved.workspaces.filter((item) => item.isCurrent).map((item) => item.workspaceId)
      ).toEqual(['main'])
      expect(saved.workspaces.find((item) => item.issue?.id === 'I_42')).toMatchObject({
        isCurrent: false,
        gitBranch: command.branchName
      })
      expect(f.git.createBranchWorktree).toHaveBeenCalledOnce()
    }
  )

  it.each(['issue/invalid name', 'HEAD', '-option', 'issue/../task', 'issue/task.lock'])(
    'rejects invalid branch %s before freezing a request and permits correction',
    async (branchName) => {
      const f = fixture()
      const command = { projectDirectory: '/project', requestId: 'correctable', branchName }
      await expect(f.prepare.create(command)).rejects.toMatchObject({
        code: 'GIT_BRANCH_NAME_INVALID'
      })
      expect(f.records.size).toBe(0)
      expect(f.git.createBranchWorktree).not.toHaveBeenCalled()
      expect(f.content.prepareTemplate).not.toHaveBeenCalled()
      await f.prepare.create({ ...command, branchName: 'issue/fixed' })
      expect(f.project().workspaces.find((item) => item.isCurrent)?.gitBranch).toBe('issue/fixed')
    }
  )

  it('freezes the chosen base on the first attempt and reuses it when creation is retried', async () => {
    const f = fixture()
    const command = {
      requestId: 'retry-base',
      projectDirectory: '/project',
      branchName: 'fix/login',
      baseBranch: 'refs/remotes/origin/main'
    }
    f.git.createBranchWorktree.mockRejectedValueOnce(new Error('Folder unavailable'))
    await expect(f.prepare.create(command)).rejects.toThrow()
    f.baseBranches.resolve.mockResolvedValue('b'.repeat(40))
    await f.prepare.create(command)
    expect(f.baseBranches.resolve).toHaveBeenCalledExactlyOnceWith('/project', command.baseBranch)
    expect(f.git.createBranchWorktree).toHaveBeenLastCalledWith(
      expect.objectContaining({ baseRef: 'a'.repeat(40) })
    )
    await expect(
      f.prepare.create({ ...command, baseBranch: 'refs/heads/main' })
    ).rejects.toMatchObject({ code: 'WORKSPACE_INITIALIZATION_CONFLICT' })
  })

  it('preserves the issue and exact base across metadata failure and recovery', async () => {
    const f = fixture()
    const issue = {
      id: 'I_42',
      repository: 'owner/repo',
      number: 42,
      title: 'Resize',
      url: 'https://github.com/owner/repo/issues/42'
    }
    const command = {
      projectDirectory: '/project',
      branchName: 'issue/42',
      requestId: 'issue-request',
      baseRef: 'a'.repeat(40),
      issue
    }
    f.projects.save.mockRejectedValueOnce(new Error('Disk unavailable'))
    await expect(f.prepare.create(command)).rejects.toThrow()
    expect(f.git.createBranchWorktree).toHaveBeenCalledWith(
      expect.objectContaining({ baseRef: command.baseRef })
    )
    const recovered = await f.prepare.create(command)
    expect(recovered.workspaces.find((w) => w.isCurrent)?.issue).toEqual(issue)
    expect(f.records.get(command.requestId)).toMatchObject({ issue, baseRef: command.baseRef })
    expect(f.git.createBranchWorktree).toHaveBeenCalledOnce()
    await expect(f.prepare.create({ ...command, baseRef: 'b'.repeat(40) })).rejects.toMatchObject({
      code: 'WORKSPACE_INITIALIZATION_CONFLICT'
    })
  })
  it('removes only invalid template references and returns the canonical saved settings', async () => {
    const f = fixture()
    f.content.listTemplateIds.mockResolvedValue([])
    expect(await f.prepare.getDefaults('/project')).toEqual({
      defaults: { templates: [], agents: defaults.agents },
      removedTemplateIds: ['dev']
    })
    expect(await f.prepare.getDefaults('/project')).toEqual({
      defaults: { templates: [], agents: defaults.agents },
      removedTemplateIds: []
    })
    expect(await f.prepare.saveDefaults('/project', defaults)).toEqual({
      defaults: { templates: [], agents: defaults.agents },
      removedTemplateIds: ['dev']
    })
  })

  it('keeps settings intact when the authoritative template query fails', async () => {
    const f = fixture()
    f.content.listTemplateIds.mockRejectedValueOnce(new Error('Library unreadable'))
    await expect(f.prepare.getDefaults('/project')).rejects.toThrow('Library unreadable')
    expect((await f.prepare.getDefaults('/project')).defaults).toEqual(defaults)
  })

  it('cleans stale defaults during creation and leaves available Agents ready to create', async () => {
    const f = fixture()
    f.content.listTemplateIds.mockResolvedValue([])
    f.content.prepareTemplate.mockRejectedValueOnce(
      createExpectedAppError('BLOCK_TEMPLATE_NOT_FOUND', 'Removed')
    )
    await f.prepare.create({
      projectDirectory: '/project',
      branchName: 'feature',
      requestId: 'cleaned'
    })
    expect(f.records.get('cleaned')?.items.map((item) => item.status)).toEqual([
      'skipped',
      'pending'
    ])
    expect((await f.prepare.getDefaults('/project')).defaults).toEqual({
      templates: [],
      agents: defaults.agents
    })
    expect(f.git.createBranchWorktree).toHaveBeenCalledOnce()
  })

  it('serializes cleanup with a newer settings save and preserves the new quantities', async () => {
    const f = fixture()
    let release!: (ids: readonly string[]) => void
    f.content.listTemplateIds.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve
        })
    )
    const cleaning = f.prepare.getDefaults('/project')
    await vi.waitFor(() => expect(release).toBeDefined())
    const saving = f.prepare.saveDefaults('/project', {
      ...defaults,
      agents: [{ providerId: 'provider', count: 4 }]
    })
    f.content.listTemplateIds.mockResolvedValue([])
    release([])
    await Promise.all([cleaning, saving])
    expect((await f.prepare.getDefaults('/project')).defaults).toEqual({
      templates: [],
      agents: [{ providerId: 'provider', count: 4 }]
    })
  })

  it('recovers into an empty workspace already discovered by Git synchronization after a metadata failure', async () => {
    const f = fixture()
    f.projects.save.mockRejectedValueOnce(new Error('Disk unavailable'))
    await f.prepare.saveDefaults('/project', {
      ...defaults,
      creation: { location: 'nearby', base: 'local', prefix: '', files: ['.env'] }
    })
    const command = { projectDirectory: '/project', branchName: 'feature', requestId: 'synced' }
    await expect(f.prepare.create(command)).rejects.toThrow()
    await f.projects.save(
      Project.fromSnapshot(f.project()).addLinkedWorktreeWorkspace({
        workspaceId: 'discovered',
        displayName: 'feature',
        gitBranch: 'feature',
        directory: '/worktrees/feature'
      })
    )
    await f.prepare.create(command)
    expect(f.directories.copyWorkspaceFiles).toHaveBeenCalledWith(
      '/project',
      '/worktrees/feature',
      ['.env']
    )
    expect(f.records.get('synced')).toMatchObject({ workspaceId: 'discovered', stage: 'ready' })
    expect(f.git.createBranchWorktree).toHaveBeenCalledOnce()
  })
  it('freezes contents for a new worktree once and never creates canvas content during reads or preparation', async () => {
    const f = fixture()
    await f.prepare.getDefaults('/project')
    expect(f.content.prepareTemplate).not.toHaveBeenCalled()
    const command = { projectDirectory: '/project', branchName: 'feature', requestId: 'request' }
    const [first, second] = await Promise.all([
      f.prepare.create(command),
      f.prepare.create(command)
    ])
    expect(first).toEqual(second)
    expect(f.git.createBranchWorktree).toHaveBeenCalledOnce()
    expect(f.content.prepareTemplate).toHaveBeenCalledOnce()
    expect(f.content.createTemplate).not.toHaveBeenCalled()
    expect(f.content.createAgent).not.toHaveBeenCalled()
    expect(f.records.get('request')).toMatchObject({
      stage: 'ready',
      worktreeCreated: true,
      workspaceId: first.workspaces.find((item) => item.isCurrent)?.workspaceId
    })
    await f.prepare.saveDefaults('/project', { templates: [], agents: [] })
    expect(f.records.get('request')?.items).toHaveLength(2)
  })

  it('uses the latest empty defaults snapshot while persisted project settings are still outdated', async () => {
    const f = fixture()
    await f.prepare.create({
      projectDirectory: '/project',
      branchName: 'feature',
      requestId: 'blank',
      defaults: { templates: [], agents: [] }
    })
    expect(f.records.get('blank')?.stage).toBe('complete')
    expect((await f.prepare.getDefaults('/project')).defaults).toEqual(defaults)
    expect(f.content.prepareTemplate).not.toHaveBeenCalled()
  })

  it('retains template preparation failures while successfully creating the worktree', async () => {
    const f = fixture()
    f.content.prepareTemplate.mockRejectedValueOnce(new Error('Missing template'))
    const created = await f.prepare.create({
      projectDirectory: '/project',
      branchName: 'feature',
      requestId: 'partial'
    })
    expect(created.workspaces).toHaveLength(2)
    expect(f.records.get('partial')?.items.map((item) => item.status)).toEqual([
      'failed',
      'pending'
    ])
  })

  it('recovers the exact worktree identity after Git succeeds but project metadata cannot be saved', async () => {
    const f = fixture()
    f.projects.save.mockRejectedValueOnce(new Error('Disk unavailable'))
    const command = {
      projectDirectory: '/project',
      branchName: 'feature',
      requestId: 'interrupted'
    }
    await expect(f.prepare.create(command)).rejects.toThrow('Disk unavailable')
    const reserved = f.records.get('interrupted')!
    const recovered = await f.prepare.create(command)
    expect(recovered.workspaces.find((item) => item.isCurrent)?.workspaceId).toBe(
      reserved.workspaceId
    )
    expect(f.git.createBranchWorktree).toHaveBeenCalledOnce()
  })

  it('does not adopt an externally created matching branch without a Git creation receipt', async () => {
    const f = fixture()
    f.git.createBranchWorktree.mockImplementationOnce(async (command) => {
      f.addGitWorktree(command.branchName, command.worktreeDirectory)
      throw new Error('Response lost before a creation receipt')
    })
    const command = { projectDirectory: '/project', branchName: 'feature', requestId: 'uncertain' }
    await expect(f.prepare.create(command)).rejects.toThrow()
    await expect(f.prepare.create(command)).rejects.toMatchObject({
      code: 'WORKSPACE_INITIALIZATION_CONFLICT'
    })
    expect(f.project().workspaces).toHaveLength(1)
  })

  it('admits only one unfinished empty-canvas operation across simultaneous requests', async () => {
    const f = fixture()
    const command = { projectDirectory: '/project', workspaceId: 'main', defaults }
    const results = await Promise.allSettled([
      f.prepare.beginEmpty({ ...command, requestId: 'one' }),
      f.prepare.beginEmpty({ ...command, requestId: 'two' })
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(f.records.size).toBe(1)
    expect(f.content.createAgent).not.toHaveBeenCalled()
  })
})

function fixture() {
  let project = Project.create({
    id: 'project',
    name: 'Project',
    directory: '/project',
    defaultWorkspaceId: 'main'
  })
    .bindDefaultWorkspaceToGit({ directory: '/project', gitBranch: 'main' })
    .toSnapshot()
  let savedDefaults = structuredClone(defaults)
  const records = new Map<string, WorkspaceInitializationSnapshot>()
  const repository: WorkspaceInitializationRepository = {
    getDefaults: async () => structuredClone(savedDefaults),
    saveDefaults: async (_id, value) => {
      savedDefaults = structuredClone(value)
    },
    find: async (id) => structuredClone(records.get(id) ?? null),
    list: async (projectId, workspaceId) =>
      [...records.values()].filter(
        (item) => item.projectId === projectId && (!workspaceId || item.workspaceId === workspaceId)
      ),
    save: async (snapshot) => {
      records.set(snapshot.id, structuredClone(snapshot))
    }
  }
  const projects = {
    findByDirectory: async () => project,
    save: vi.fn(async (value: Project) => {
      project = value.toSnapshot()
    })
  }
  let inspection: GitRepositoryInspection = {
    isGitRepository: true,
    currentBranch: 'main',
    localBranches: ['main'],
    branches: []
  }
  const addGitWorktree = (name: string, directory: string) => {
    inspection = {
      ...inspection,
      localBranches: [...inspection.localBranches, name],
      branches: [
        ...inspection.branches,
        { name, worktreeDirectory: directory, isCurrent: false, isLocked: false, lockReason: null }
      ]
    }
  }
  const git = {
    inspectRepository: vi.fn(async () => inspection),
    createBranchWorktree: vi.fn<GitWorkspacePort['createBranchWorktree']>(async (command) => {
      addGitWorktree(command.branchName, command.worktreeDirectory)
    }),
    isWorkingTreeClean: async () => true,
    checkoutBranch: async () => {},
    removeBranchWorktree: async () => {},
    lockBranchWorktree: async () => {},
    unlockBranchWorktree: async () => {},
    pruneWorktrees: async () => {}
  }
  const directories = {
    copyWorkspaceFiles: vi.fn(async () => {}),
    resolveBranchWorkspaceDirectory: ({ branchName }: { branchName: string }) =>
      `/worktrees/${branchName}`
  }
  const transactions = new ProjectWorkspaceTransactionCoordinator()
  const base = new CreateBranchWorkspaceUseCase(projects, git, directories, transactions)
  const content = {
    listTemplateIds: vi.fn(async (): Promise<readonly string[]> => ['dev']),
    hasPreparedTemplate: vi.fn(async () => false),
    isEmpty: vi.fn(async () => true),
    prepareTemplate: vi.fn(async () => 'Dev'),
    createTemplate: vi.fn(),
    createAgent: vi.fn(),
    run: vi.fn()
  }
  const baseBranches = { open: vi.fn(), resolve: vi.fn(async () => 'a'.repeat(40)) }
  let remembered = ProjectRegistry.empty().rememberProject('/project')
  const registry = {
    get: async () => remembered.toSnapshot(),
    save: async (value: ProjectRegistry) => {
      remembered = value
    }
  }
  const prepare = new PrepareWorkspaceInitializationUseCase({
    projects,
    registry,
    git,
    directories,
    baseBranches,
    repository,
    content,
    transactions,
    createWorkspace: (command, onCreated) => base.execute(command, onCreated)
  })
  return {
    prepare,
    initialize: new InitializeWorkspaceContentUseCase(
      repository,
      content,
      async () => true,
      prepare
    ),
    directories,
    registry,
    transactions,
    baseBranches,
    content,
    git,
    projects,
    records,
    project: () => project,
    addGitWorktree
  }
}
