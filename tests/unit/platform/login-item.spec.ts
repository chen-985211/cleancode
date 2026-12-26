import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLoginItem } from '../../../src/platform/electron-main/loginItem'

function desktop(platform: NodeJS.Platform, packaged = true) {
  const native = {
    getLoginItemSettings: vi.fn(() => ({
      openAtLogin: false,
      status: 'not-registered',
      executableWillLaunchAtLogin: false
    })),
    setLoginItemSettings: vi.fn()
  }
  return {
    native,
    item: createLoginItem({
      platform,
      packaged,
      native,
      configDirectory: '/unused',
      executable: '/usr/bin/cleancode'
    })
  }
}
it.each(['darwin', 'win32', 'linux'] as const)(
  'never registers development Electron on %s',
  (platform) => {
    const { native, item } = desktop(platform, false)
    expect(item.read()).toBe('development')
    expect(() => item.set(true)).toThrow()
    expect(native.setLoginItemSettings).not.toHaveBeenCalled()
    expect(native.getLoginItemSettings).not.toHaveBeenCalled()
  }
)
it('reports pending macOS approval and changes made in system settings', () => {
  const { native, item } = desktop('darwin')
  expect(item.read()).toBe('disabled')
  item.set(true)
  expect(native.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true })
  const state = native.getLoginItemSettings()
  state.status = 'requires-approval'
  native.getLoginItemSettings.mockReturnValue(state)
  expect(item.read()).toBe('requires-approval')
  Object.assign(state, { status: 'enabled', openAtLogin: true })
  expect(item.read()).toBe('enabled')
  item.set(false)
  expect(native.setLoginItemSettings).toHaveBeenLastCalledWith({ openAtLogin: false })
})
it('checks the effective Windows login status after Task Manager disables startup', () => {
  const { native, item } = desktop('win32')
  const state = native.getLoginItemSettings()
  state.openAtLogin = true
  native.getLoginItemSettings.mockReturnValue(state)
  expect(item.read()).toBe('blocked')
  state.executableWillLaunchAtLogin = true
  expect(item.read()).toBe('enabled')
  item.set(false)
  expect(native.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: false })
})
it('handles only the CleanCode XDG entry, quotes the executable, and respects desktop overrides', () => {
  const configDirectory = mkdtempSync(join(tmpdir(), 'login-item-'))
  try {
    const options = {
      platform: 'linux',
      packaged: true,
      configDirectory,
      executable: '/opt/My App/CleanCode.AppImage',
      native: desktop('linux').native
    } as const
    const item = createLoginItem(options)
    expect(item.read()).toBe('disabled')
    item.set(true)
    const path = join(configDirectory, 'autostart', 'io.github.chen-985211.cleancode.desktop')
    const original = readFileSync(path, 'utf8')
    expect(original).toContain('Exec="/opt/My App/CleanCode.AppImage"')
    expect(createLoginItem(options).read()).toBe('enabled')
    for (const entry of ['Hidden=true', 'X-GNOME-Autostart-enabled=false']) {
      writeFileSync(path, original + entry + '\n')
      expect(item.read()).toBe('disabled')
      item.set(true)
      expect(item.read()).toBe('enabled')
    }
    item.set(false)
    expect(existsSync(path)).toBe(false)
    item.set(false)
    writeFileSync(path, '[Desktop Entry]\nExec=another-app\n')
    expect(item.read()).toBe('unavailable')
    expect(() => item.set(true)).toThrow()
    expect(() => item.set(false)).toThrow()
    expect(readFileSync(path, 'utf8')).toContain('another-app')
  } finally {
    rmSync(configDirectory, { recursive: true, force: true })
  }
})
