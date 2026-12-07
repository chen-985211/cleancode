import {
  isWorkspaceFilePath,
  type WorkspaceFilesApi
} from '../../contexts/project/application/dto/WorkspaceFiles'
import { createIpcError } from '../ipc/IpcError'
import { registerIpcHandler, type IpcMainLike } from '../ipc/registerIpcHandler'
import { workspaceFileChannels } from '../ipc/workspaceFileChannels'
import type { Logger } from '../logging/Logger'
import type { IpcMainInvokeEvent, WebContents } from 'electron'
import { finishWorkspaceFileUnload } from './workspaceFileWindowLifecycle'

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
  registerIpcHandler({
    ipcMain,
    logger,
    scope: 'project.files',
    operation: 'finishUnload',
    channel: workspaceFileChannels.finishUnload,
    handler: (allow, event) => {
      if (typeof allow !== 'boolean') return invalid()
      finishWorkspaceFileUnload((event as IpcMainInvokeEvent).sender, allow)
    }
  })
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
            scope.gitBranch === undefined ||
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
