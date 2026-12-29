import type { BranchWorkspaceDirectoryPort } from '../../contexts/project/application/ports/BranchWorkspaceDirectoryPort'
import type {
  CurrentGitBranchPort,
  GitWorkspacePort
} from '../../contexts/project/application/ports/GitWorkspacePort'
import type { ProjectRegistryRepository } from '../../contexts/project/application/ports/ProjectRegistryRepository'
import type { ProjectRepository } from '../../contexts/project/application/ports/ProjectRepository'
import type { WorkspaceAgentLifecyclePort } from '../../contexts/project/application/ports/WorkspaceAgentLifecyclePort'
import type { WorkspaceRunLifecyclePort } from '../../contexts/project/application/ports/WorkspaceRunLifecyclePort'
import { ArchiveBranchWorkspaceUseCase } from '../../contexts/project/application/use-cases/ArchiveBranchWorkspaceUseCase'
import { CheckoutMainWorkspaceBranchUseCase } from '../../contexts/project/application/use-cases/CheckoutMainWorkspaceBranchUseCase'
import { CreateBranchWorkspaceUseCase } from '../../contexts/project/application/use-cases/CreateBranchWorkspaceUseCase'
import { CreateOrOpenProjectUseCase } from '../../contexts/project/application/use-cases/CreateOrOpenProjectUseCase'
import { ListGitBranchNavigationUseCase } from '../../contexts/project/application/use-cases/ListGitBranchNavigationUseCase'
import { ForgetProjectUseCase } from '../../contexts/project/application/use-cases/ForgetProjectUseCase'
import { ProjectRegistryTransactionCoordinator } from '../../contexts/project/application/use-cases/ProjectRegistryTransactionCoordinator'
import { ProjectWorkspaceTransactionCoordinator } from '../../contexts/project/application/use-cases/ProjectWorkspaceTransactionCoordinator'
import { RememberProjectUseCase } from '../../contexts/project/application/use-cases/RememberProjectUseCase'
import { ReorderProjectsUseCase } from '../../contexts/project/application/use-cases/ReorderProjectsUseCase'
import { SelectCurrentProjectUseCase } from '../../contexts/project/application/use-cases/SelectCurrentProjectUseCase'
import { SwitchBranchWorkspaceUseCase } from '../../contexts/project/application/use-cases/SwitchBranchWorkspaceUseCase'
import { SynchronizeProjectGitStateUseCase } from '../../contexts/project/application/use-cases/SynchronizeProjectGitStateUseCase'
import type { ProjectIpcHandlersInput } from './projectIpcHandlers'
import { createWorkspaceExternalOpenRuntime } from './workspaceExternalOpenRuntimeComposition'
import { BrowseWorkspaceFiles } from '../../contexts/project/application/use-cases/BrowseWorkspaceFiles'
import { FileSystemWorkspaceFiles } from '../../contexts/project/infrastructure/filesystem/FileSystemWorkspaceFiles'
import { GitWorkspaceReader } from '../../contexts/project/infrastructure/filesystem/GitWorkspaceReader'
import { createWorkbenchGitNavigation } from './workbenchGitNavigation'
import { guardWorkspaceFileArchive } from './workspaceFileWindowLifecycle'

export function createProjectLifecycleUseCases(input: {
  readonly agentLifecycle: WorkspaceAgentLifecyclePort
  readonly runLifecycle: WorkspaceRunLifecyclePort
  readonly branchDirectories: BranchWorkspaceDirectoryPort
  readonly gitWorkspace: GitWorkspacePort & CurrentGitBranchPort
  readonly projectRegistry: ProjectRegistryRepository
  readonly projects: ProjectRepository
  readonly workspaceTransactions?: ProjectWorkspaceTransactionCoordinator
}) {
  const registryTransactions = new ProjectRegistryTransactionCoordinator()
  const workspaceTransactions =
    input.workspaceTransactions ?? new ProjectWorkspaceTransactionCoordinator()
  const archiveBranchWorkspace = new ArchiveBranchWorkspaceUseCase(
    input.projects,
    input.gitWorkspace,
    input.agentLifecycle,
    workspaceTransactions,
    input.runLifecycle,
    guardWorkspaceFileArchive
  )
  const checkoutMainWorkspaceBranch = new CheckoutMainWorkspaceBranchUseCase(
    input.projects,
    input.gitWorkspace,
    workspaceTransactions
  )
  const createBranchWorkspace = new CreateBranchWorkspaceUseCase(
    input.projects,
    input.gitWorkspace,
    input.branchDirectories,
    workspaceTransactions
  )
  const createOrOpenProjectUseCase = new CreateOrOpenProjectUseCase(
    input.projects,
    input.gitWorkspace,
    input.agentLifecycle,
    workspaceTransactions,
    input.runLifecycle
  )
  const forgetProject = new ForgetProjectUseCase(
    input.projectRegistry,
    input.agentLifecycle,
    workspaceTransactions,
    registryTransactions,
    input.runLifecycle
  )
  const rememberProjectUseCase = new RememberProjectUseCase(
    input.projectRegistry,
    registryTransactions
  )
  const reorderProjects = new ReorderProjectsUseCase(input.projectRegistry, registryTransactions)
  const selectCurrentProjectUseCase = new SelectCurrentProjectUseCase(
    input.projectRegistry,
    registryTransactions
  )
  const switchBranchWorkspace = new SwitchBranchWorkspaceUseCase(
    input.projects,
    workspaceTransactions
  )
  const synchronizeProjectGitState = new SynchronizeProjectGitStateUseCase(
    input.projects,
    input.gitWorkspace,
    input.agentLifecycle,
    workspaceTransactions,
    input.runLifecycle
  )
  const listNavigation = new ListGitBranchNavigationUseCase(input.projects, input.gitWorkspace)
  const gitNavigation = createWorkbenchGitNavigation((projectDirectory) =>
    listNavigation.execute({ projectDirectory })
  )
  const projectIpcHandlers = {
    archiveBranchWorkspace: (command) => archiveBranchWorkspace.execute(command),
    checkoutMainWorkspaceBranch: (command) => checkoutMainWorkspaceBranch.execute(command),
    createBranchWorkspace: (command) => createBranchWorkspace.execute(command),
    createOrOpenProject: (command) => createOrOpenProjectUseCase.execute(command),
    forgetProject: async (directory) => {
      const result = await forgetProject.execute({ directory })
      gitNavigation.forget(directory)
      return result
    },
    reorderProjects: (command) => reorderProjects.execute(command),
    switchBranchWorkspace: (command) => switchBranchWorkspace.execute(command),
    synchronizeProjectGitState: async (command) => {
      const { project, changed, navigation } =
        await synchronizeProjectGitState.executeWithNavigation(command)
      // Unchecked-out branches and lock reasons can change without changing Project.
      return changed || !gitNavigation.matches(project, navigation) ? { project, navigation } : null
    },
    ...createWorkspaceExternalOpenRuntime(input.projects)
  } satisfies Pick<
    ProjectIpcHandlersInput,
    | 'archiveBranchWorkspace'
    | 'checkoutMainWorkspaceBranch'
    | 'createBranchWorkspace'
    | 'createOrOpenProject'
    | 'forgetProject'
    | 'getWorkspaceExternalOpenCapabilities'
    | 'openWorkspaceExternally'
    | 'reorderProjects'
    | 'switchBranchWorkspace'
    | 'synchronizeProjectGitState'
  >

  return {
    workspaceFiles: new BrowseWorkspaceFiles(
      input.projects,
      input.projectRegistry,
      new FileSystemWorkspaceFiles(),
      input.gitWorkspace,
      workspaceTransactions,
      new GitWorkspaceReader()
    ),
    createBranchWorkspaceUseCase: createBranchWorkspace,
    createOrOpenProjectUseCase,
    projectIpcHandlers,
    gitNavigation,
    registryTransactions,
    rememberProjectUseCase,
    selectCurrentProjectUseCase
  }
}
