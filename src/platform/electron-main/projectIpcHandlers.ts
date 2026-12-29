import { createIpcError } from '../ipc/IpcError'
import { ProjectRegistryTransactionCoordinator } from '../../contexts/project/application/use-cases/ProjectRegistryTransactionCoordinator'
import type { BlockGraphSnapshot } from '../../contexts/block-graph/application/dto/BlockGraphSnapshot'
import type {
  GitBranchNavigationItemSnapshot,
  GitBranchNavigationSnapshot,
  GitWorktreeNavigationItemSnapshot
} from '../../contexts/project/application/dto/GitBranchNavigationSnapshot'
import type { ProjectSnapshot } from '../../contexts/project/application/dto/ProjectSnapshot'
import type {
  WorkspaceExternalOpenCapabilitiesSnapshot,
  WorkspaceExternalOpenTarget
} from '../../contexts/project/application/dto/WorkspaceExternalOpen'

import type { CreateInitializedWorkspaceCommand } from '../../contexts/project/application/use-cases/PrepareWorkspaceInitializationUseCase'
import { normalizeWorkspaceDefaults } from '../../contexts/project/domain/value-objects/WorkspaceDefaults'
import type { IpcMainLike } from '../ipc/registerIpcHandler'
import { registerIpcHandler } from '../ipc/registerIpcHandler'
import type { Logger } from '../logging/Logger'
import type { WorkbenchGitSource } from './workbenchGitNavigation'

interface WorkbenchSnapshot {
  readonly project: ProjectSnapshot
  readonly gitWorktrees?: readonly GitWorktreeNavigationItemSnapshot[]
  readonly gitBranches: readonly GitBranchNavigationItemSnapshot[]
  readonly graph: BlockGraphSnapshot
}

export interface ProjectIpcHandlersInput {
  readonly ipcMain: IpcMainLike
  readonly logger: Logger
  readonly selectProjectDirectory: () => Promise<string | null>
  readonly inferProjectName: (directory: string) => string
  readonly createOrOpenProject: (command: {
    readonly directory: string
    readonly name: string
  }) => Promise<ProjectSnapshot>
  readonly createBranchWorkspace: (
    command: CreateInitializedWorkspaceCommand
  ) => Promise<ProjectSnapshot>
  readonly switchBranchWorkspace: (command: {
    readonly projectDirectory: string
    readonly workspaceId: string
  }) => Promise<ProjectSnapshot>
  readonly archiveBranchWorkspace: (command: {
    readonly projectDirectory: string
    readonly workspaceId: string
    readonly lockedWorktreeConfirmation?: { readonly lockReason: string | null }
  }) => Promise<ProjectSnapshot>
  readonly checkoutMainWorkspaceBranch: (command: {
    readonly projectDirectory: string
    readonly branchName: string
  }) => Promise<ProjectSnapshot>
  readonly synchronizeProjectGitState: (command: { readonly projectDirectory: string }) => Promise<{
    readonly project: ProjectSnapshot
    readonly navigation: GitBranchNavigationSnapshot
  } | null>
  readonly forgetProject: (directory: string) => Promise<unknown>
  readonly rememberProject: (directory: string) => Promise<void>
  readonly reorderProjects: (command: {
    readonly projectDirectory: string
    readonly beforeProjectDirectory: string | null
  }) => Promise<unknown>
  readonly selectCurrentProject: (directory: string) => Promise<void>
  readonly loadWorkbench: (
    project: ProjectSnapshot,
    source?: WorkbenchGitSource
  ) => Promise<WorkbenchSnapshot>
  readonly loadRememberedWorkbenches: () => Promise<WorkbenchSnapshot[]>
  readonly getWorkspaceExternalOpenCapabilities: () => Promise<WorkspaceExternalOpenCapabilitiesSnapshot>
  readonly openWorkspaceExternally: (command: {
    readonly projectDirectory: string
    readonly target: WorkspaceExternalOpenTarget
    readonly workspaceId: string
  }) => Promise<void>
}

export function registerProjectIpcHandlers(input: ProjectIpcHandlersInput): void {
  // Keep workspace and registry selection in request order, including workbench
  // loading. A slow earlier load must not commit its project after a later choice.
  const workspaceSelections = new ProjectRegistryTransactionCoordinator()
  registerIpcHandler<void, WorkbenchSnapshot | null>({
    channel: 'cleancode:add-project',
    handler: async () => {
      const projectDirectory = await input.selectProjectDirectory()

      if (!projectDirectory) {
        return null
      }

      const project = await input.createOrOpenProject({
        directory: projectDirectory,
        name: input.inferProjectName(projectDirectory)
      })

      await input.rememberProject(project.directory)

      return input.loadWorkbench(project)
    },
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'addProject',
    scope: 'project.workspace',
    successLogLevel: 'info'
  })

  registerIpcHandler<void, WorkbenchSnapshot[]>({
    channel: 'cleancode:list-workbenches',
    handler: () => input.loadRememberedWorkbenches(),
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'listWorkbenches',
    scope: 'project.workspace'
  })

  registerIpcHandler<void, WorkspaceExternalOpenCapabilitiesSnapshot>({
    channel: 'cleancode:get-workspace-external-open-capabilities',
    handler: () => input.getWorkspaceExternalOpenCapabilities(),
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'getWorkspaceExternalOpenCapabilities',
    scope: 'project.workspace'
  })

  registerIpcHandler<unknown, void>({
    channel: 'cleancode:open-workspace-externally',
    handler: (command) =>
      input.openWorkspaceExternally({
        projectDirectory: readStringField(command, 'projectDirectory'),
        target: readWorkspaceExternalOpenTarget(command),
        workspaceId: readStringField(command, 'workspaceId')
      }),
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'openWorkspaceExternally',
    scope: 'project.workspace'
  })

  registerIpcHandler<unknown, WorkbenchSnapshot>({
    channel: 'cleancode:create-branch-workspace',
    handler: async (command) => {
      const baseBranch =
        isRecord(command) && command.baseBranch !== undefined
          ? readStringField(command, 'baseBranch')
          : undefined
      if (baseBranch !== undefined && !/^refs\/(heads|remotes)\/.+/.test(baseBranch))
        throw createIpcError('INVALID_IPC_COMMAND', 'Invalid workspace base branch.')
      const selectWorkspace = isRecord(command) ? command.selectWorkspace : undefined
      if (selectWorkspace !== undefined && selectWorkspace !== false)
        throw createIpcError('INVALID_IPC_COMMAND', 'Invalid workspace selection option.')
      const deferSelection = baseBranch !== undefined || selectWorkspace === false
      const project = await input.createBranchWorkspace({
        ...(baseBranch ? { baseBranch } : {}),
        ...(deferSelection ? { selectWorkspace: false } : {}),
        projectDirectory: readStringField(command, 'projectDirectory'),
        branchName: readStringField(command, 'branchName'),
        ...(isRecord(command) && command.requestId !== undefined
          ? { requestId: readStringField(command, 'requestId') }
          : {}),
        ...(isRecord(command) && command.defaults !== undefined
          ? { defaults: normalizeWorkspaceDefaults(command.defaults) }
          : {})
      })

      return deferSelection ? input.loadWorkbench(project) : loadAndSelectWorkbench(input, project)
    },
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'createBranchWorkspace',
    scope: 'project.git',
    successLogLevel: 'info'
  })

  registerIpcHandler<unknown, WorkbenchSnapshot>({
    channel: 'cleancode:switch-branch-workspace',
    handler: (command) =>
      workspaceSelections.run(async () => {
        const project = await input.switchBranchWorkspace({
          projectDirectory: readStringField(command, 'projectDirectory'),
          workspaceId: readStringField(command, 'workspaceId')
        })

        return loadAndSelectWorkbench(input, project, 'selection')
      }),
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'switchBranchWorkspace',
    scope: 'project.workspace',
    successLogLevel: 'info'
  })

  registerIpcHandler<unknown, WorkbenchSnapshot>({
    channel: 'cleancode:archive-branch-workspace',
    handler: async (command) => {
      const lockedWorktreeConfirmation = readLockedWorktreeConfirmation(command)
      const project = await input.archiveBranchWorkspace({
        projectDirectory: readStringField(command, 'projectDirectory'),
        workspaceId: readStringField(command, 'workspaceId'),
        ...(lockedWorktreeConfirmation ? { lockedWorktreeConfirmation } : {})
      })

      return loadAndSelectWorkbench(input, project)
    },
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'archiveBranchWorkspace',
    scope: 'project.git',
    successLogLevel: 'info'
  })

  registerIpcHandler<unknown, WorkbenchSnapshot>({
    channel: 'cleancode:checkout-main-workspace-branch',
    handler: (command) =>
      workspaceSelections.run(async () => {
        const project = await input.checkoutMainWorkspaceBranch({
          projectDirectory: readStringField(command, 'projectDirectory'),
          branchName: readStringField(command, 'branchName')
        })

        return loadAndSelectWorkbench(input, project)
      }),
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'checkoutMainWorkspaceBranch',
    scope: 'project.git',
    successLogLevel: 'info'
  })

  registerIpcHandler<unknown, WorkbenchSnapshot | null>({
    channel: 'cleancode:synchronize-project-git-state',
    handler: async (command) => {
      const update = await input.synchronizeProjectGitState({
        projectDirectory: readStringField(command, 'projectDirectory')
      })

      return update ? input.loadWorkbench(update.project, update.navigation) : null
    },
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'synchronizeProjectGitState',
    scope: 'project.git'
  })

  registerIpcHandler<{ readonly projectDirectory: string }, WorkbenchSnapshot[]>({
    channel: 'cleancode:remove-project',
    handler: async (command) => {
      await input.forgetProject(command.projectDirectory)

      return input.loadRememberedWorkbenches()
    },
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'removeProject',
    scope: 'project.workspace',
    successLogLevel: 'info'
  })

  registerIpcHandler<unknown, WorkbenchSnapshot[]>({
    channel: 'cleancode:reorder-project',
    handler: async (command) => {
      await input.reorderProjects({
        projectDirectory: readStringField(command, 'projectDirectory'),
        beforeProjectDirectory: readNullableStringField(command, 'beforeProjectDirectory')
      })

      return input.loadRememberedWorkbenches()
    },
    ipcMain: input.ipcMain,
    logger: input.logger,
    operation: 'reorderProject',
    scope: 'project.workspace'
  })
}

async function loadAndSelectWorkbench(
  input: ProjectIpcHandlersInput,
  project: ProjectSnapshot,
  reason?: 'selection'
): Promise<WorkbenchSnapshot> {
  const workbench = await input.loadWorkbench(project, reason)

  await input.selectCurrentProject(project.directory)

  return workbench
}

function readStringField(command: unknown, fieldName: string): string {
  if (!isRecord(command) || typeof command[fieldName] !== 'string') {
    throw createIpcError('INVALID_IPC_COMMAND', `Invalid IPC command: ${fieldName} is required.`)
  }

  return command[fieldName]
}

function readNullableStringField(command: unknown, fieldName: string): string | null {
  if (
    !isRecord(command) ||
    (typeof command[fieldName] !== 'string' && command[fieldName] !== null)
  ) {
    throw createIpcError(
      'INVALID_IPC_COMMAND',
      `Invalid IPC command: ${fieldName} must be a string or null.`
    )
  }

  return command[fieldName]
}

function readLockedWorktreeConfirmation(
  command: unknown
): { readonly lockReason: string | null } | undefined {
  if (!isRecord(command) || command.lockedWorktreeConfirmation === undefined) {
    return undefined
  }

  const confirmation = command.lockedWorktreeConfirmation
  if (
    !isRecord(confirmation) ||
    (typeof confirmation.lockReason !== 'string' && confirmation.lockReason !== null)
  ) {
    throw createIpcError(
      'INVALID_IPC_COMMAND',
      'Invalid IPC command: lockedWorktreeConfirmation.lockReason must be a string or null.'
    )
  }

  return { lockReason: confirmation.lockReason }
}

function readWorkspaceExternalOpenTarget(command: unknown): WorkspaceExternalOpenTarget {
  if (!isRecord(command) || (command.target !== 'vscode' && command.target !== 'folder')) {
    throw createIpcError(
      'INVALID_IPC_COMMAND',
      'Invalid IPC command: target must be vscode or folder.'
    )
  }

  return command.target
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
