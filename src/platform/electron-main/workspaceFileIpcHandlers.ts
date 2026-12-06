import {
  isWorkspaceFilePath,
  type WorkspaceFilesApi
} from '../../contexts/project/application/dto/WorkspaceFiles'
import type { ProjectRegistryRepository } from '../../contexts/project/application/ports/ProjectRegistryRepository'
import type { ProjectRepository } from '../../contexts/project/application/ports/ProjectRepository'
import { BrowseWorkspaceFiles } from '../../contexts/project/application/use-cases/BrowseWorkspaceFiles'
import { FileSystemWorkspaceFiles } from '../../contexts/project/infrastructure/filesystem/FileSystemWorkspaceFiles'
import { createIpcError } from '../ipc/IpcError'
import { registerIpcHandler, type IpcMainLike } from '../ipc/registerIpcHandler'
import { workspaceFileChannels } from '../ipc/workspaceFileChannels'
import type { Logger } from '../logging/Logger'

function invalid(): never {
  throw createIpcError('INVALID_IPC_COMMAND', 'Invalid workspace file request.')
}

export function registerWorkspaceFileHandlers(
  ipcMain: IpcMainLike,
  logger: Logger,
  files: WorkspaceFilesApi
) {
  for (const operation of ['list', 'search', 'read'] as const) {
    registerIpcHandler<unknown, unknown>({
      ipcMain,
      logger,
      operation,
      scope: 'project.files',
      channel: workspaceFileChannels[operation],
      handler: (command) => {
        if (!command || typeof command !== 'object') return invalid()
        const { projectDirectory, workspaceId, path, query } = command as Record<string, unknown>
        if (
          typeof projectDirectory !== 'string' ||
          !projectDirectory.trim() ||
          projectDirectory.length > 4096 ||
          typeof workspaceId !== 'string' ||
          !workspaceId.trim() ||
          workspaceId.length > 512
        )
          return invalid()
        if (operation === 'search') {
          if (typeof query !== 'string' || !query.trim() || query.length > 256) return invalid()
          return files.search({ projectDirectory, workspaceId, query })
        }
        if (!isWorkspaceFilePath(path, operation === 'list')) return invalid()
        return files[operation]({ projectDirectory, workspaceId, path })
      }
    })
  }
}

export function registerWorkspaceFiles(
  ipc: IpcMainLike,
  logger: Logger,
  projects: ProjectRepository,
  registry: ProjectRegistryRepository
) {
  registerWorkspaceFileHandlers(
    ipc,
    logger,
    new BrowseWorkspaceFiles(projects, registry, new FileSystemWorkspaceFiles())
  )
}
