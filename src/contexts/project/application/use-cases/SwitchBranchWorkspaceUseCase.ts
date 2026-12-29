import { createProjectError } from '../errors/ProjectErrors'
import { Project } from '../../domain/aggregates/Project'

import type { ProjectSnapshot } from '../dto/ProjectSnapshot'
import type { ProjectRepository } from '../ports/ProjectRepository'
import { areProjectSnapshotsEqual } from '../services/ProjectGitStateSynchronization'
import { ProjectWorkspaceTransactionCoordinator } from './ProjectWorkspaceTransactionCoordinator'

export interface SwitchBranchWorkspaceCommand {
  readonly projectDirectory: string
  readonly workspaceId: string
}

export class SwitchBranchWorkspaceUseCase {
  constructor(
    private readonly projectRepository: ProjectRepository,
    private readonly transactionCoordinator = new ProjectWorkspaceTransactionCoordinator()
  ) {}

  async execute(command: SwitchBranchWorkspaceCommand): Promise<ProjectSnapshot> {
    return this.transactionCoordinator.run(command.projectDirectory, () =>
      this.executeTransaction(command)
    )
  }

  private async executeTransaction(
    command: SwitchBranchWorkspaceCommand
  ): Promise<ProjectSnapshot> {
    const projectSnapshot = await this.projectRepository.findByDirectory(command.projectDirectory)

    if (!projectSnapshot) {
      throw createProjectError('PROJECT_NOT_FOUND', 'Project was not found.')
    }

    const project = Project.fromSnapshot(projectSnapshot).switchCurrentWorkspace(
      command.workspaceId
    )

    const selected = project.toSnapshot()
    if (!areProjectSnapshotsEqual(projectSnapshot, selected)) {
      await this.projectRepository.save(project)
    }

    return selected
  }
}
