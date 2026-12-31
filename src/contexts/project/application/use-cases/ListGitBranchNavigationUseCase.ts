import { createProjectError } from '../errors/ProjectErrors'
import { projectGitNavigation } from '../services/projectGitNavigation'

import type { GitBranchNavigationSnapshot } from '../dto/GitBranchNavigationSnapshot'
import type { GitWorkspacePort } from '../ports/GitWorkspacePort'
import type { ProjectRepository } from '../ports/ProjectRepository'

export interface ListGitBranchNavigationCommand {
  readonly projectDirectory: string
}

export class ListGitBranchNavigationUseCase {
  constructor(
    private readonly projectRepository: ProjectRepository,
    private readonly gitWorkspacePort: GitWorkspacePort
  ) {}

  async execute(command: ListGitBranchNavigationCommand): Promise<GitBranchNavigationSnapshot> {
    const project = await this.projectRepository.findByDirectory(command.projectDirectory)

    if (!project) {
      throw createProjectError('PROJECT_NOT_FOUND', 'Project was not found.')
    }

    const inspection = await this.gitWorkspacePort.inspectRepository(project.directory)

    return projectGitNavigation(project, inspection)
  }
}
