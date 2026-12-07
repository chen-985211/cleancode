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
import type { IpcMainInvokeEvent, WebContents } from 'electron'

function invalid(): never {
  throw createIpcError('INVALID_IPC_COMMAND', 'Invalid workspace file request.')
}

function parseScope(command: Record<string, unknown>) {
  const { projectDirectory, workspaceId, gitBranch } = command
  if (
    typeof projectDirectory !== 'string' ||
    !projectDirectory.trim() ||
    projectDirectory.length > 4096 ||
    typeof workspaceId !== 'string' ||
    !workspaceId.trim() ||
    workspaceId.length > 512 ||
    (gitBranch !== undefined &&
      gitBranch !== null &&
      (typeof gitBranch !== 'string' || gitBranch.length > 4096))
  )
    return invalid()
  return { projectDirectory, workspaceId, ...(gitBranch === undefined ? {} : { gitBranch }) }
}

function watchId(value: unknown): string {
  if (typeof value !== 'string' || !value.length || value.length > 128) return invalid()
  return value
}

export function registerWorkspaceFileHandlers(
  ipcMain: IpcMainLike,
  logger: Logger,
  files: WorkspaceFilesApi
) {
  for (const operation of ['list', 'search', 'read', 'save'] as const) {
    registerIpcHandler<unknown, unknown>({
      ipcMain,
      logger,
      operation,
      scope: 'project.files',
      channel: workspaceFileChannels[operation],
      handler: (command) => {
        if (!command || typeof command !== 'object') return invalid()
        const input = command as Record<string, unknown>
        const scope = parseScope(input)
        const { path, query } = input
        if (operation === 'search') {
          if (typeof query !== 'string' || !query.trim() || query.length > 256) return invalid()
          return files.search({ ...scope, query })
        }
        if (!isWorkspaceFilePath(path, operation === 'list')) return invalid()
        if (operation === 'save') {
          const { text, expectedRevision } = input
          if (
            typeof text !== 'string' ||
            typeof expectedRevision !== 'string' ||
            !/^[a-f0-9]{64}$/.test(expectedRevision)
          )
            return invalid()
          return files.save({ ...scope, path, text, expectedRevision })
        }
        return files[operation]({ ...scope, path })
      }
    })
  }

  // Each renderer owns one panel. A late start or stop must never replace its successor.
  const watches = new Map<WebContents, { id: string; dispose: () => void }>()
  registerIpcHandler({
    ipcMain,
    logger,
    operation: 'watch',
    scope: 'project.files',
    channel: workspaceFileChannels.watch,
    handler: async (command, event) => {
      if (!command || typeof command !== 'object') return invalid()
      const input = command as Record<string, unknown>
      const scope = parseScope(input)
      const id = watchId(input.id)
      const { sender } = event as IpcMainInvokeEvent
      watches.get(sender)?.dispose()
      let stop: (() => void) | undefined
      const dispose = () => {
        if (watches.get(sender)?.dispose !== dispose) return
        watches.delete(sender)
        sender.removeListener('destroyed', dispose)
        sender.removeListener('did-navigate', dispose)
        sender.removeListener('render-process-gone', dispose)
        stop?.()
      }
      watches.set(sender, { id, dispose })
      sender.once('destroyed', dispose)
      sender.once('did-navigate', dispose)
      sender.once('render-process-gone', dispose)
      try {
        stop = await files.watch(scope, (changes) => {
          if (watches.get(sender)?.dispose === dispose && !sender.isDestroyed())
            sender.send(workspaceFileChannels.changed, { id, changes })
        })
        if (watches.get(sender)?.dispose !== dispose) stop()
      } catch (error) {
        dispose()
        throw error
      }
    }
  })
  registerIpcHandler({
    ipcMain,
    logger,
    operation: 'unwatch',
    scope: 'project.files',
    channel: workspaceFileChannels.unwatch,
    handler: (command, event) => {
      const id = watchId(command)
      const current = watches.get((event as IpcMainInvokeEvent).sender)
      if (current?.id === id) current.dispose()
    }
  })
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
