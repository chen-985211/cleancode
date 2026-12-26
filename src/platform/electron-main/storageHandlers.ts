import { registerIpcHandler, type IpcMainLike } from '../ipc/registerIpcHandler'
import { createIpcError } from '../ipc/IpcError'
import type { StorageApi } from '../ipc/desktopPreferences'
import type { Logger } from '../logging/Logger'

export function registerStorageHandlers(ipcMain: IpcMainLike, logger: Logger, api: StorageApi) {
  for (const action of ['info', 'usage', 'clear'] as const) {
    registerIpcHandler<unknown>({
      ipcMain,
      logger,
      scope: 'platform.storage',
      operation: 'storage-' + action,
      channel: 'cleancode:storage-' + action,
      handler: async (command) => {
        if (command !== (action === 'clear' ? true : undefined))
          throw createIpcError('INVALID_IPC_COMMAND', 'Invalid storage request')
        return api[action]()
      }
    })
  }
}
