import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { shell } from 'electron'
import { getDesktopPreferences } from './desktopPreferences'

export async function openPreferredBrowser(address: string) {
  const browser = getDesktopPreferences().browser
  if (browser === 'system' || !/^https?:\/\//iu.test(address)) return shell.openExternal(address)
  const name = { chrome: 'Google Chrome', firefox: 'Firefox', safari: 'Safari' }[browser]
  const program =
    process.platform === 'darwin'
      ? '/usr/bin/open'
      : process.platform === 'win32'
        ? join(
            process.env.ProgramFiles ?? 'C:\\Program Files',
            browser === 'chrome'
              ? 'Google/Chrome/Application/chrome.exe'
              : 'Mozilla Firefox/firefox.exe'
          )
        : browser === 'chrome'
          ? 'google-chrome'
          : 'firefox'
  const args = process.platform === 'darwin' ? ['-a', name, address] : [address]
  try {
    if (process.platform !== 'darwin' && browser === 'safari') return shell.openExternal(address)
    await new Promise<void>((resolve, reject) => {
      const child = spawn(program, args, { stdio: 'ignore', detached: true, windowsHide: true })
      child.once('error', reject)
      if (process.platform === 'darwin')
        child.once('exit', (code) =>
          code === 0 ? resolve() : reject(new Error('Browser unavailable'))
        )
      else
        child.once('spawn', () => {
          child.unref()
          resolve()
        })
    })
  } catch {
    await shell.openExternal(address)
  }
}
