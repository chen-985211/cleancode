import { spawn } from 'node:child_process'
import { app, BrowserWindow, shell } from 'electron'
import { getDesktopPreferences } from './desktopPreferences'
import { readExternalHttpAddress } from './electronExternalNavigationPolicy'
import { browserName, SystemBrowsers } from './SystemBrowsers'
import { consoleLogger } from '../logging/ConsoleLogSink'

export const systemBrowsers = new SystemBrowsers({
  defaultBrowser: async () => {
    const name = browserName(app.getApplicationNameForProtocol('https://example.invalid/').trim())
    return name ? { name } : null
  }
})

function launchBrowser(path: string, address: string) {
  const mac = process.platform === 'darwin'
  // macOS opens a bundle. Elsewhere a successful spawn is the handoff, not browser exit.
  return new Promise<void>((resolve, reject) => {
    const child = spawn(mac ? '/usr/bin/open' : path, mac ? ['-a', path, address] : [address], {
      stdio: 'ignore',
      detached: true,
      windowsHide: true
    })
    child.once('error', reject)
    if (mac)
      child.once('exit', (code) =>
        code === 0 ? resolve() : reject(new Error('Browser unavailable'))
      )
    else
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
  })
}

export async function openPreferredBrowser(target: string) {
  const address = readExternalHttpAddress(target)
  if (!address) throw new Error('Invalid web address')
  const { browser } = getDesktopPreferences()
  if (browser === 'system') return shell.openExternal(address)

  const selected = await systemBrowsers.resolve(browser)
  if (selected) {
    try {
      await launchBrowser(selected.path, address)
      return
    } catch {
      // The file may have changed since validation. Keep the preference for the next link.
    }
  }
  await shell.openExternal(address)
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed() || window.webContents.isDestroyed()) continue
    try {
      window.webContents.send('cleancode:browser-fallback')
    } catch {
      consoleLogger.warn({
        scope: 'platform.preferences',
        operation: 'notifyBrowserFallback',
        outcome: 'failure'
      })
    }
  }
}
