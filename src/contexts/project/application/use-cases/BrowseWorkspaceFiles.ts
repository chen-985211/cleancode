import type {
  WorkspaceFileChangeListener,
  WorkspaceFileEdit,
  WorkspaceFilesApi,
  WorkspaceFileScope,
  WorkspaceFileSearch,
  WorkspaceFileTarget
} from '../dto/WorkspaceFiles'
import { createProjectError } from '../errors/ProjectErrors'
import type { ProjectRegistryRepository } from '../ports/ProjectRegistryRepository'
import type { ProjectRepository } from '../ports/ProjectRepository'
import type { WorkspaceFilesPort } from '../ports/WorkspaceFilesPort'
import type { CurrentGitBranchPort } from '../ports/GitWorkspacePort'
import type {
  WorkspaceGitApi,
  WorkspaceGitHistoryQuery,
  WorkspaceGitSelection
} from '../dto/WorkspaceGit'
import type { WorkspaceGitPort } from '../ports/WorkspaceGitPort'
import type { ProjectWorkspaceTransactionCoordinator } from './ProjectWorkspaceTransactionCoordinator'

export class BrowseWorkspaceFiles implements WorkspaceFilesApi, WorkspaceGitApi {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly registry: ProjectRegistryRepository,
    private readonly files: WorkspaceFilesPort,
    private readonly git: CurrentGitBranchPort,
    private readonly transactions: ProjectWorkspaceTransactionCoordinator,
    private readonly review: WorkspaceGitPort
  ) {}

  async overview(scope: WorkspaceFileScope) {
    const result = await this.review.overview(await this.workspaceDirectory(scope))
    if (
      result.kind === 'repository' &&
      scope.gitBranch !== undefined &&
      scope.gitBranch !== result.branch
    )
      throw staleCheckout()
    return result
  }

  async history(target: WorkspaceGitHistoryQuery) {
    return this.review.history(
      await this.workspaceDirectory(target),
      target.head,
      target.skip,
      target.skip === 0 ? target.originMain : undefined
    )
  }

  async commitFiles(target: WorkspaceFileScope & { commit: string }) {
    return this.review.commitFiles(await this.workspaceDirectory(target), target.commit)
  }

  async diff(target: WorkspaceFileScope & WorkspaceGitSelection) {
    const directory = await this.workspaceDirectory(target)
    if (
      typeof target.comparison === 'string' &&
      target.gitBranch !== undefined &&
      (await this.git.readCheckout(directory)).branch !== target.gitBranch
    )
      throw staleCheckout()
    return this.review.diff(directory, target)
  }

  async watch(scope: WorkspaceFileScope, notify: WorkspaceFileChangeListener) {
    return this.files.watch(await this.workspaceDirectory(scope), notify)
  }

  async list(target: WorkspaceFileTarget) {
    return this.files.list(await this.workspaceDirectory(target), target.path)
  }

  async search(target: WorkspaceFileSearch, signal?: AbortSignal) {
    return this.files.search(await this.workspaceDirectory(target), target.query, signal)
  }

  async read(target: WorkspaceFileTarget) {
    const directory = await this.workspaceDirectory(target)
    if (typeof target.gitBranch === 'string') return this.files.read(directory, target.path)
    const checkout = await this.git.readCheckout(directory)
    if (target.gitBranch === null && checkout.branch !== null) throw staleCheckout()
    const preview = await this.files.read(directory, target.path)
    if (preview.kind !== 'text' || !checkout.detachedHead) return preview
    if ((await this.git.readCheckout(directory)).detachedHead !== checkout.detachedHead)
      throw staleCheckout()
    return { ...preview, detachedHead: checkout.detachedHead }
  }

  async save(target: WorkspaceFileTarget & WorkspaceFileEdit) {
    return this.transactions.run(target.projectDirectory, async () => {
      const directory = await this.workspaceDirectory(target)
      const assertCurrentBranch = async (activeDirectory: string) => {
        if (activeDirectory !== directory) throw staleCheckout()
        const checkout = await this.git.readCheckout(directory)
        if (checkout.branch !== target.gitBranch || checkout.detachedHead !== target.detachedHead)
          throw staleCheckout()
      }
      await assertCurrentBranch(directory)
      const result = await this.files.save(
        directory,
        target.path,
        {
          expectedRevision: target.expectedRevision,
          text: target.text
        },
        async () => assertCurrentBranch(await this.workspaceDirectory(target))
      )
      if (target.detachedHead && result.kind === 'conflict' && result.current.kind === 'text') {
        await assertCurrentBranch(await this.workspaceDirectory(target))
        return {
          kind: 'conflict' as const,
          current: { ...result.current, detachedHead: target.detachedHead }
        }
      }
      return result
    })
  }

  private async workspaceDirectory({
    projectDirectory,
    workspaceId,
    gitBranch
  }: WorkspaceFileScope) {
    const registry = await this.registry.get()
    if (
      registry.currentProjectDirectory !== projectDirectory ||
      !registry.projectDirectories.includes(projectDirectory)
    ) {
      throw createProjectError('PROJECT_NOT_REMEMBERED', 'The selected project is unavailable.')
    }
    const project = await this.projects.findByDirectory(projectDirectory)
    const workspace = project?.workspaces.find(
      (item) => item.isCurrent && item.workspaceId === workspaceId
    )
    if (!workspace || (gitBranch !== undefined && workspace.gitBranch !== gitBranch))
      throw createProjectError(
        'BRANCH_WORKSPACE_NOT_FOUND',
        'The selected workspace is unavailable.'
      )
    return workspace.directory
  }
}

function staleCheckout() {
  return createProjectError(
    'BRANCH_WORKSPACE_NOT_FOUND',
    'The checked out branch or commit has changed.'
  )
}
