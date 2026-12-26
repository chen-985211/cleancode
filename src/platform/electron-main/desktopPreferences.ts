import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  desktopDefaults,
  isLoginItemPatch,
  isPreferencePatch,
  type DesktopPreferenceSnapshot,
  type DesktopPreferences,
  type LoginItemState
} from '../ipc/desktopPreferences'
import { createIpcError } from '../ipc/IpcError'
import { registerIpcHandler, type IpcMainLike } from '../ipc/registerIpcHandler'
import type { Logger } from '../logging/Logger'
let preferences: DesktopPreferences = desktopDefaults
const observers = new Set<() => void>()
export function observeDesktopPreferences(fn: () => void) {
  observers.add(fn)
  return () => {
    observers.delete(fn)
  }
}

export const getDesktopPreferences = () => preferences

export function registerDesktopPreferences(
  ipcMain: IpcMainLike,
  logger: Logger,
  directory: string,
  login?: { read(): LoginItemState; set(enabled: boolean): void }
) {
  const path = join(directory, 'desktop-preferences-v1.json')
  preferences = desktopDefaults
  if (existsSync(path)) {
    try {
      const data = JSON.parse(readFileSync(path, 'utf8'))
      for (const [k, v] of Object.entries(data)) {
        const entry = { [k]: v }
        if (isPreferencePatch(entry)) preferences = { ...preferences, ...entry }
      }
    } catch {
      preferences = desktopDefaults
    }
  }
  const io = { ipcMain, logger, scope: 'platform.preferences' }
  // The OS owns login items. Never restore or persist them in the local preference file.
  function snapshot(): DesktopPreferenceSnapshot {
    let loginItem: LoginItemState = 'unavailable'
    try {
      if (login) loginItem = login.read()
    } catch {
      logger.warn({ scope: io.scope, operation: 'readLoginItem', outcome: 'failure' })
    }
    return { ...preferences, loginItem }
  }
  registerIpcHandler({
    ...io,
    channel: 'cleancode:preferences-read',
    operation: 'readDesktopPreferences',
    handler: (input) => {
      if (input !== undefined)
        throw createIpcError('INVALID_IPC_COMMAND', 'Unexpected preference query')
      return snapshot()
    }
  })
  registerIpcHandler({
    ...io,
    channel: 'cleancode:preferences-update',
    operation: 'updateDesktopPreferences',
    handler: (input) => {
      if (login && isLoginItemPatch(input)) {
        login.set(input.openAtLogin)
        return snapshot()
      }
      if (!isPreferencePatch(input))
        throw createIpcError('INVALID_IPC_COMMAND', 'Invalid preferences')
      const next = { ...preferences, ...input }
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path + '.tmp', JSON.stringify(next), { mode: 0o600 })
      renameSync(path + '.tmp', path)
      preferences = next
      observers.forEach((fn) => fn())

      return snapshot()
    }
  })
}
