import { BrowserWindow, Notification, shell } from 'electron'
import { createIpcError } from '../ipc/IpcError'
import { registerIpcHandler, type IpcMainLike } from '../ipc/registerIpcHandler'
import type { Logger } from '../logging/Logger'
export function registerDesktopAlerts(ipcMain: IpcMainLike, logger: Logger) {
  registerIpcHandler({
    ipcMain,
    logger,
    channel: 'cleancode:alert',
    operation: 'showAlert',
    scope: 'platform.notifications',
    handler: (command) => {
      const alert = command as Record<string, unknown>
      if (
        !alert ||
        typeof alert.title !== 'string' ||
        alert.title.length > 100 ||
        typeof alert.system !== 'boolean' ||
        typeof alert.sound !== 'boolean' ||
        typeof alert.front !== 'boolean'
      )
        throw createIpcError('INVALID_IPC_COMMAND', 'Invalid alert')
      if (alert.sound) shell.beep()
      if (
        alert.system &&
        (!alert.front || !BrowserWindow.getFocusedWindow()) &&
        Notification.isSupported()
      ) {
        const notification = new Notification({
          title: 'cleancode',
          body: alert.title,
          silent: true
        })
        notification.once('click', () => {
          const window = BrowserWindow.getAllWindows()[0]
          if (window) {
            window.show()
            window.focus()
          }
        })
        notification.show()
      }
    }
  })
}
