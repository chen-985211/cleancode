import { createProjectError } from '../errors/ProjectErrors'
import { projectGitNavigation } from '../services/projectGitNavigation'
import { Project } from '../../domain/aggregates/Project'

import type { GitBranchNavigationSnapshot } from '../dto/GitBranchNavigationSnapshot'
import type { ProjectSnapshot } from '../dto/ProjectSnapshot'
import type { GitWorkspacePort } from '../ports/GitWorkspacePort'
import type { ProjectRepository } from '../ports/ProjectRepository'
import {
  noopWorkspaceAgentLifecyclePort,
  type WorkspaceAgentLifecyclePort
} from '../ports/WorkspaceAgentLifecyclePort'
import {
  noopWorkspaceRunLifecyclePort,
  type WorkspaceRunLifecyclePort
} from '../ports/WorkspaceRunLifecyclePort'
import {
  areProjectSnapshotsEqual,
  saveSynchronizedProject,
  synchronizeProjectGitBinding
} from '../services/ProjectGitStateSynchronization'
import { ProjectWorkspaceTransactionCoordinator } from './ProjectWorkspaceTransactionCoordinator'

export interface SynchronizeProjectGitStateCommand {
  readonly projectDirectory: string
}

interface SynchronizedGitState {
  readonly project: ProjectSnapshot
  readonly changed: boolean
  readonly navigation: GitBranchNavigationSnapshot
}

export class SynchronizeProjectGitStateUseCase {
  constructor(
    private readonly projectRepository: ProjectRepository,
    private readonly gitWorkspacePort: GitWorkspacePort,
    private readonly workspaceAgentLifecyclePort: WorkspaceAgentLifecyclePort = noopWorkspaceAgentLifecyclePort,
    private readonly transactionCoordinator = new ProjectWorkspaceTransactionCoordinator(),
    private readonly workspaceRunLifecyclePort: WorkspaceRunLifecyclePort = noopWorkspaceRunLifecyclePort
  ) {}

  async execute(command: SynchronizeProjectGitStateCommand): Promise<ProjectSnapshot | null> {
    const result = await this.executeWithNavigation(command)
    return result.changed ? result.project : null
  }

  executeWithNavigation(command: SynchronizeProjectGitStateCommand): Promise<SynchronizedGitState> {
    return this.transactionCoordinator.run(command.projectDirectory, () =>
      this.executeTransaction(command)
    )
  }

  private async executeTransaction(
    command: SynchronizeProjectGitStateCommand
  ): Promise<SynchronizedGitState> {
    const projectSnapshot = await this.projectRepository.findByDirectory(command.projectDirectory)

    if (!projectSnapshot) {
      throw createProjectError('PROJECT_NOT_FOUND', 'Project was not found.')
    }

    const project = Project.fromSnapshot(projectSnapshot)
    const inspection = await this.gitWorkspacePort.inspectRepository(project.directory)
    const synchronizedProject = synchronizeProjectGitBinding(project, inspection)
    const synchronizedSnapshot = synchronizedProject.toSnapshot()
    const navigation = projectGitNavigation(synchronizedSnapshot, inspection)

    if (areProjectSnapshotsEqual(projectSnapshot, synchronizedSnapshot)) {
      this.workspaceAgentLifecyclePort.resolveProjectQuarantines(project.directory)
      this.workspaceRunLifecyclePort.resolveProjectQuarantines(project.directory)
      return { project: synchronizedSnapshot, changed: false, navigation }
    }

    await saveSynchronizedProject({
      afterCommit: () => {
        this.workspaceAgentLifecyclePort.resolveProjectQuarantines(project.directory)
        this.workspaceRunLifecyclePort.resolveProjectQuarantines(project.directory)
      },
      currentSnapshot: projectSnapshot,
      project: synchronizedProject,
      projectRepository: this.projectRepository,
      workspaceRunLifecyclePort: this.workspaceRunLifecyclePort
    })

    return { project: synchronizedSnapshot, changed: true, navigation }
  }
}
