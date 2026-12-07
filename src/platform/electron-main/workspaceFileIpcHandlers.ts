import { isWorkspaceFilePath } from '../../contexts/project/application/dto/WorkspaceFiles'
import type { BrowseWorkspaceFiles } from '../../contexts/project/application/use-cases/BrowseWorkspaceFiles'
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

function onWindowGone(sender: WebContents, release: () => void) {
  sender.once('destroyed', release)
  sender.once('did-navigate', release)
  sender.once('render-process-gone', release)
  return () => {
    sender.removeListener('destroyed', release)
    sender.removeListener('did-navigate', release)
    sender.removeListener('render-process-gone', release)
  }
}

export function registerWorkspaceFileHandlers(
  ipcMain: IpcMainLike,
  logger: Logger,
  files: Pick<BrowseWorkspaceFiles, 'watch' | 'list' | 'search' | 'read' | 'save'>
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
  const searches = new Map<WebContents, { id: string; cancel: () => void }>()
  registerIpcHandler({
    ipcMain,
    logger,
    scope: 'project.files',
    operation: 'search',
    channel: workspaceFileChannels.search,
    handler: async (command, event) => {
      if (!command || typeof command !== 'object') return invalid()
      const input = command as Record<string, unknown>
      const scope = parseScope(input)
      const id = watchId(input.requestId)
      const { query } = input
      if (typeof query !== 'string' || !query.trim() || query.length > 256) return invalid()
      const { sender } = event as IpcMainInvokeEvent
      searches.get(sender)?.cancel()
      const controller = new AbortController()
      const cancel = () => controller.abort()
      searches.set(sender, { id, cancel })
      const unsubscribe = onWindowGone(sender, cancel)
      try {
        return await files.search({ ...scope, query }, controller.signal)
      } finally {
        unsubscribe()
        if (searches.get(sender)?.cancel === cancel) searches.delete(sender)
      }
    }
  })
  registerIpcHandler({
    ipcMain,
    logger,
    scope: 'project.files',
    operation: 'cancelSearch',
    channel: workspaceFileChannels.cancelSearch,
    handler: (command, event) => {
      const id = watchId(command)
      const search = searches.get((event as IpcMainInvokeEvent).sender)
      if (search?.id === id) search.cancel()
    }
  })
  for (const operation of ['list', 'read', 'save'] as const) {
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
        const { path } = input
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
        unsubscribe()
        stop?.()
      }
      watches.set(sender, { id, dispose })
      const unsubscribe = onWindowGone(sender, dispose)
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
