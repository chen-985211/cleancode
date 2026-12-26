import { registerStorageHandlers } from '../../../src/platform/electron-main/storageHandlers'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IpcInvokeResult } from '../../../src/platform/ipc/registerIpcHandler'
import type { Logger } from '../../../src/platform/logging/Logger'
import { registerDesktopPreferences } from '../../../src/platform/electron-main/desktopPreferences'
class FakeIpcMain {
  readonly handlers = new Map<
    string,
    (event: unknown, command?: unknown) => Promise<IpcInvokeResult<unknown>>
  >()

  handle(
    channel: string,
    listener: (event: unknown, command?: unknown) => Promise<IpcInvokeResult<unknown>>
  ): void {
    this.handlers.set(channel, listener)
  }

  invoke<TResult>(
    channel: string,
    event: unknown,
    command?: unknown
  ): Promise<IpcInvokeResult<TResult>> {
    const handler = this.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler(event, command) as Promise<IpcInvokeResult<TResult>>
  }
}

const silentLogger: Logger = {
  debug: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn()
}
it('keeps login state in the OS and upgrades legacy close-to-tray settings independently', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'desktop-login-'))
  const path = join(dir, 'desktop-preferences-v1.json')
  const legacy = JSON.stringify({ background: true, openAtLogin: true, loginItem: 'enabled' })
  writeFileSync(path, legacy)
  const login = {
    read: vi.fn((): 'enabled' | 'disabled' | 'requires-approval' => 'disabled'),
    set: vi.fn()
  }
  const ipc = new FakeIpcMain()
  const read = () => ipc.invoke('cleancode:preferences-read', {})
  const update = (patch: unknown) => ipc.invoke('cleancode:preferences-update', {}, patch)
  try {
    registerDesktopPreferences(ipc, silentLogger, dir, login)
    expect(await read()).toMatchObject({
      ok: true,
      value: { background: true, minimizeToTray: false, loginItem: 'disabled' }
    })
    expect(login.set).not.toHaveBeenCalled()
    for (const patch of [
      { openAtLogin: 1 },
      { openAtLogin: true, background: true },
      { openAtLogin: true, path: 'other' },
      { loginItem: 'enabled' },
      { minimizeToTray: 1 }
    ]) {
      expect(await update(patch)).toMatchObject({
        ok: false,
        error: { code: 'INVALID_IPC_COMMAND' }
      })
    }
    expect(login.set).not.toHaveBeenCalled()
    login.read.mockReturnValue('requires-approval')
    expect(await update({ openAtLogin: true })).toMatchObject({
      ok: true,
      value: { loginItem: 'requires-approval' }
    })
    expect(login.set).toHaveBeenCalledExactlyOnceWith(true)
    expect(readFileSync(path, 'utf8')).toBe(legacy)
    login.read.mockReturnValue('enabled')
    expect(await read()).toMatchObject({ ok: true, value: { loginItem: 'enabled' } })
    await update({ minimizeToTray: true })
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(
      expect.objectContaining({ minimizeToTray: true, background: true })
    )
    expect(readFileSync(path, 'utf8')).not.toMatch(/openAtLogin|loginItem/)
    login.read.mockReturnValue('disabled')
    registerDesktopPreferences(ipc, silentLogger, dir, login)
    expect(await read()).toMatchObject({
      ok: true,
      value: { background: true, minimizeToTray: true, loginItem: 'disabled' }
    })
    expect(login.set).toHaveBeenCalledTimes(1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
it('isolates login item failures from local preferences', async ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), 'desktop-login-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const ipc = new FakeIpcMain()
  const denied = () => {
    throw new Error('denied')
  }
  registerDesktopPreferences(ipc, silentLogger, dir, { read: denied, set: denied })
  const set = (patch: unknown) => ipc.invoke('cleancode:preferences-update', {}, patch)
  expect(await set({ openAtLogin: true })).toMatchObject({ ok: false })
  expect(await set({ minimizeToTray: true })).toMatchObject({
    ok: true,
    value: { loginItem: 'unavailable', minimizeToTray: true }
  })
})

it('rejects unsafe values and restores validated patches across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'preferences-'))
  try {
    const ipc = new FakeIpcMain()
    registerDesktopPreferences(ipc, silentLogger, dir)
    const set = (input: unknown) => ipc.invoke('cleancode:preferences-update', {}, input)
    expect(await set({ retention: '7' })).toMatchObject({ ok: true })
    expect(await set({ retention: '0' })).toMatchObject({ ok: false })
    expect(await set({ background: true, awake: true })).toMatchObject({
      ok: true,
      value: { background: true, awake: true }
    })
    expect(await set({ awake: 'true' })).toMatchObject({ ok: false })
    expect(await set({ shell: 'bash' })).toMatchObject({ ok: true, value: { shell: 'bash' } })
    expect(await set({ shell: 'bash -c' })).toMatchObject({ ok: false })
    expect(await set({ editor: 'cursor' })).toMatchObject({ ok: false })
    expect(await set({ browser: 'chrome' })).toMatchObject({ ok: true })
    for (const change of [
      null,
      { editor: 'shell' },
      { path: 'file' },
      { browser: 'chrome', file: 'path' }
    ]) {
      expect(await set(change)).toMatchObject({ ok: false, error: { code: 'INVALID_IPC_COMMAND' } })
    }
    registerDesktopPreferences(ipc, silentLogger, dir)
    expect(await ipc.invoke('cleancode:preferences-read', {})).toMatchObject({
      ok: true,
      value: { browser: 'chrome' }
    })
  } finally {
    rmSync(dir, { force: true, recursive: true })
  }
})

it('rejects renderer paths and needs explicit cache confirmation', async () => {
  const ipc = new FakeIpcMain()
  const clear = vi.fn(async () => 0)
  registerStorageHandlers(ipc, silentLogger, {
    info: async () => ({ directory: '/state', cache: 5 }),
    clear,
    usage: async () => []
  })
  expect(await ipc.invoke('cleancode:storage-usage', {}, '/other')).toMatchObject({ ok: false })
  expect(await ipc.invoke('cleancode:storage-clear', {})).toMatchObject({ ok: false })
  expect(clear).not.toHaveBeenCalled()
  expect(await ipc.invoke('cleancode:storage-clear', {}, true)).toMatchObject({
    ok: true,
    value: 0
  })
  expect(clear).toHaveBeenCalledTimes(1)
})
