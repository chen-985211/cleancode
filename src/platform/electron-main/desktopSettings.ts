import { systemBrowsers } from './openPreferredBrowser'
import { createLoginItem } from './loginItem'
import { app, dialog, ipcMain, session } from 'electron'
import { TerminalShellPreferences } from '../../contexts/run/application/services/TerminalShellPreferences'
import { SystemTerminalShells } from '../../contexts/run/infrastructure/pty/SystemTerminalShells'
import {
  registerDesktopPreferences,
  getDesktopPreferences,
  observeDesktopPreferences
} from './desktopPreferences'
import { registerDesktopAlerts } from './desktopAlerts'
import { registerStorageHandlers } from './storageHandlers'
import { measureWorkspace, pruneRotatedLogs } from './desktopStorage'
import { consoleLogger } from '../logging/ConsoleLogSink'
import type { WorkspaceUsage } from '../ipc/desktopPreferences'
import type { FindProjectByDirectoryUseCase } from '../../contexts/project/application/use-cases/FindProjectByDirectoryUseCase'
import { ListRememberedProjectsUseCase } from '../../contexts/project/application/use-cases/ListRememberedProjectsUseCase'
import type { ProjectRegistryRepository } from '../../contexts/project/application/ports/ProjectRegistryRepository'

export function registerDesktopSettings(
  directory: string,
  registry: ProjectRegistryRepository,
  projects: FindProjectByDirectoryUseCase
) {
  const login = createLoginItem({
    platform: process.platform,
    packaged: app.isPackaged,
    native: app,
    configDirectory: app.getPath('appData'),
    executable:
      process.platform === 'linux' ? process.env.APPIMAGE || process.execPath : process.execPath
  })
  const service = new TerminalShellPreferences(new SystemTerminalShells())
  registerDesktopPreferences(
    ipcMain,
    consoleLogger,
    directory,
    login,
    {
      service,
      async pick() {
        const result = await dialog.showOpenDialog({ properties: ['openFile', 'showHiddenFiles'] })
        return result.canceled ? null : (result.filePaths[0] ?? null)
      }
    },
    {
      service: systemBrowsers,
      async pick() {
        const ext =
          process.platform === 'darwin' ? 'app' : process.platform === 'win32' ? 'exe' : undefined
        const result = await dialog.showOpenDialog({
          properties: ['openFile', 'showHiddenFiles'],
          filters: ext ? [{ name: '*.' + ext, extensions: [ext] }] : []
        })
        return result.canceled ? null : (result.filePaths[0] ?? null)
      }
    }
  )
  registerDesktopAlerts(ipcMain, consoleLogger)
  let last: string | undefined
  function scheduleCleanup() {
    const { retention } = getDesktopPreferences()
    if (last === retention) return
    last = retention
    void pruneRotatedLogs(directory, retention).catch(() =>
      consoleLogger.warn({ scope: 'platform.storage', operation: 'expireLogs', outcome: 'failure' })
    )
  }
  scheduleCleanup()
  observeDesktopPreferences(scheduleCleanup)
  let scan: Promise<WorkspaceUsage[]> | undefined
  async function usage() {
    const { projectDirectories } = await new ListRememberedProjectsUseCase(registry).execute()
    const rows: WorkspaceUsage[] = []
    const deadline = Date.now() + 15000
    for (const path of projectDirectories) {
      const project = await projects.execute({ directory: path }).catch(() => null)
      if (!project) {
        rows.push({ name: path, bytes: 0, partial: true })
        continue
      }
      for (const workspace of project.workspaces) {
        const size = await measureWorkspace(workspace.directory, deadline)
        rows.push({ name: project.name + ' / ' + workspace.displayName, ...size })
      }
    }
    return rows
  }
  registerStorageHandlers(ipcMain, consoleLogger, {
    info: async () => ({ directory, cache: await session.defaultSession.getCacheSize() }),
    usage: () =>
      (scan ??= usage().finally(() => {
        scan = undefined
      })),
    clear: async () => {
      await session.defaultSession.clearCache()
      return session.defaultSession.getCacheSize()
    }
  })
  return () => service.forLaunch(getDesktopPreferences().shell)
}
