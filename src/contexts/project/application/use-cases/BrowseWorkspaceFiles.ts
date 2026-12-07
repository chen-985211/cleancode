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
import type { GitWorkspacePort } from '../ports/GitWorkspacePort'
import type { ProjectWorkspaceTransactionCoordinator } from './ProjectWorkspaceTransactionCoordinator'

export class BrowseWorkspaceFiles implements WorkspaceFilesApi {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly registry: ProjectRegistryRepository,
    private readonly files: WorkspaceFilesPort,
    private readonly git: Pick<GitWorkspacePort, 'inspectRepository'>,
    private readonly transactions: ProjectWorkspaceTransactionCoordinator
  ) {}

  async watch(scope: WorkspaceFileScope, notify: WorkspaceFileChangeListener) {
    return this.files.watch(await this.workspaceDirectory(scope), notify)
  }

  async list(target: WorkspaceFileTarget) {
    return this.files.list(await this.workspaceDirectory(target), target.path)
  }

  async search(target: WorkspaceFileSearch) {
    return this.files.search(await this.workspaceDirectory(target), target.query)
  }

  async read(target: WorkspaceFileTarget) {
    return this.files.read(await this.workspaceDirectory(target), target.path)
  }

  async save(target: WorkspaceFileTarget & WorkspaceFileEdit) {
    return this.transactions.run(target.projectDirectory, async () => {
      const directory = await this.workspaceDirectory(target)
      const actual = await this.git.inspectRepository(directory)
      if (actual.currentBranch !== target.gitBranch)
        throw createProjectError(
          'BRANCH_WORKSPACE_NOT_FOUND',
          'The checked out branch has changed.'
        )
      return this.files.save(directory, target.path, {
        expectedRevision: target.expectedRevision,
        text: target.text
      })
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
