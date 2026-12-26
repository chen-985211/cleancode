import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

import type { LoginItemState } from '../ipc/desktopPreferences'

interface LoginOptions {
  platform: NodeJS.Platform
  packaged: boolean
  configDirectory: string
  executable: string
  native: {
    getLoginItemSettings(): {
      openAtLogin: boolean
      status: string
      executableWillLaunchAtLogin: boolean
    }
    setLoginItemSettings(settings: { openAtLogin: boolean }): void
  }
}

function unavailable(state: 'development' | 'unavailable') {
  return {
    read: (): LoginItemState => state,
    set() {
      throw new Error('Login items unavailable')
    }
  }
}

export function createLoginItem(options: LoginOptions) {
  const { platform, packaged, native, configDirectory, executable } = options
  if (!packaged) return unavailable('development')
  if (platform === 'linux') return linuxLoginItem(configDirectory, executable)
  if (platform !== 'win32' && platform !== 'darwin') return unavailable('unavailable')
  return {
    read(): LoginItemState {
      const item = native.getLoginItemSettings()
      if (platform === 'darwin' && item.status === 'requires-approval') return 'requires-approval'
      if (!item.openAtLogin) return 'disabled'
      if (platform === 'win32' && !item.executableWillLaunchAtLogin) return 'blocked'
      return 'enabled'
    },
    set(openAtLogin: boolean) {
      native.setLoginItemSettings({ openAtLogin })
    }
  }
}

function linuxLoginItem(configDirectory: string, executable: string) {
  if (!executable.startsWith('/') || /[\r\n\t]/.test(executable)) return unavailable('unavailable')
  const directory = join(configDirectory, 'autostart')
  const path = join(directory, 'io.github.chen-985211.cleancode.desktop')
  const marker = 'X-CleanCode-Autostart=true'
  // Escape the Exec argument first, then the desktop entry's string escapes.
  const quoted = executable
    .replace(/["\x60$\\]/g, '\\$&')
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '%%')
  const command = 'Exec="' + quoted + '"'
  const contents = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=CleanCode',
    marker,
    command,
    ''
  ].join('\n')
  function read(): LoginItemState {
    const file = lstatSync(path, { throwIfNoEntry: false })
    if (!file) return 'disabled'
    if (!file.isFile()) return 'unavailable'
    const lines = readFileSync(path, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
    if (!lines.includes(marker)) return 'unavailable'
    if (lines.includes('Hidden=true') || lines.includes('X-GNOME-Autostart-enabled=false'))
      return 'disabled'
    return lines.includes(command) ? 'enabled' : 'disabled'
  }
  return {
    read,
    set(enabled: boolean) {
      if (read() === 'unavailable') throw new Error('Autostart entry is not managed by CleanCode')
      if (!enabled) {
        rmSync(path, { force: true })
        return
      }
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      const temp = join(directory, '.cleancode-' + randomUUID())
      try {
        writeFileSync(temp, contents, { flag: 'wx', mode: 0o600 })
        renameSync(temp, path)
      } finally {
        rmSync(temp, { force: true })
      }
    }
  }
}
