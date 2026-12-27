import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { SystemBrowsers } from './SystemBrowsers'
import type { TerminalShellPreferences } from '../../contexts/run/application/services/TerminalShellPreferences'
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
  login?: { read(): LoginItemState; set(enabled: boolean): void },
  shells?: { service: TerminalShellPreferences; pick(): Promise<string | null> },
  browsers?: {
    service: Pick<SystemBrowsers, 'list' | 'isPath' | 'check'>
    pick(): Promise<string | null>
  }
) {
  const path = join(directory, 'desktop-preferences-v1.json')
  preferences = desktopDefaults
  if (existsSync(path)) {
    try {
      const data = JSON.parse(readFileSync(path, 'utf8'))
      for (const [k, v] of Object.entries(data)) {
        if (k === 'shell' && typeof v === 'string' && shells?.service.isPath(v)) {
          preferences = { ...preferences, shell: v }
          continue
        }
        if (k === 'browser' && typeof v === 'string' && browsers?.service.isPath(v)) {
          preferences = { ...preferences, browser: v }
          continue
        }
        const entry = { [k]: v }
        if (isPreferencePatch(entry)) preferences = { ...preferences, ...entry }
      }
    } catch {
      preferences = desktopDefaults
    }
  }
  const io = { ipcMain, logger, scope: 'platform.preferences' }
  function save(patch: Partial<DesktopPreferences>) {
    const next = { ...preferences, ...patch }
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path + '.tmp', JSON.stringify(next), { mode: 0o600 })
    renameSync(path + '.tmp', path)
    preferences = next
    observers.forEach((fn) => fn())
  }
  if (shells) {
    registerIpcHandler({
      ...io,
      channel: 'cleancode:list-terminal-shells',
      operation: 'listTerminalShells',
      handler: (input) => {
        if (input !== undefined)
          throw createIpcError('INVALID_IPC_COMMAND', 'Unexpected shell query')
        return shells.service.list(preferences.shell)
      }
    })
    let selecting = false
    registerIpcHandler({
      ...io,
      channel: 'cleancode:select-terminal-shell',
      operation: 'selectTerminalShell',
      handler: async (input) => {
        if (selecting || (input !== null && typeof input !== 'string'))
          throw createIpcError('INVALID_IPC_COMMAND', 'Invalid shell selection')
        selecting = true
        try {
          const value = input === null ? await shells.pick() : input
          if (value === null) return 'cancelled'
          const shell = await shells.service.validateSelection(
            value,
            input === null,
            preferences.shell
          )
          if (!shell) return 'invalid'
          save({ shell })
          return 'saved'
        } finally {
          selecting = false
        }
      }
    })
  }
  let selectingBrowser = false
  if (browsers) {
    const { service, pick } = browsers
    registerIpcHandler({
      ...io,
      channel: 'cleancode:list-browsers',
      operation: 'listBrowsers',
      handler: (input) => {
        if (input !== undefined)
          throw createIpcError('INVALID_IPC_COMMAND', 'Unexpected browser query')
        return service.list(preferences.browser)
      }
    })
    registerIpcHandler({
      ...io,
      channel: 'cleancode:select-browser',
      operation: 'selectBrowser',
      handler: async (input) => {
        if (selectingBrowser || (input !== null && typeof input !== 'string'))
          throw createIpcError('INVALID_IPC_COMMAND', 'Invalid browser selection')
        selectingBrowser = true
        try {
          const browser = input === null ? await pick() : input
          if (browser === null) return 'cancelled'
          if (browser !== 'system') {
            if (!service.isPath(browser)) return 'invalid'
            // A custom path must originate in the main process's file picker.
            if (input !== null && browser !== preferences.browser) {
              const { options } = await service.list('system')
              if (!options.some((item) => item.path === browser)) return 'invalid'
            }
            if (!(await service.check(browser))) return 'invalid'
          }
          save({ browser })
          return 'saved'
        } finally {
          selectingBrowser = false
        }
      }
    })
  }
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
    handler: async (input) => {
      if (login && isLoginItemPatch(input)) {
        login.set(input.openAtLogin)
        return snapshot()
      }
      if (!isPreferencePatch(input) || (selectingBrowser && input.browser !== undefined))
        throw createIpcError('INVALID_IPC_COMMAND', 'Invalid preferences')
      if (
        shells &&
        input.shell &&
        input.shell !== 'auto' &&
        (await shells.service.list(input.shell)).unavailable
      ) {
        throw createIpcError('INVALID_IPC_COMMAND', 'Unavailable shell')
      }
      if (
        browsers &&
        input.browser &&
        input.browser !== 'system' &&
        (await browsers.service.list(input.browser)).unavailable
      ) {
        throw createIpcError('INVALID_IPC_COMMAND', 'Unavailable browser')
      }
      save(input)

      return snapshot()
    }
  })
}
