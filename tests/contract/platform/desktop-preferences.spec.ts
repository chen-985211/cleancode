import { TerminalShellPreferences } from '../../../src/contexts/run/application/services/TerminalShellPreferences'
import { basename, isAbsolute } from 'node:path'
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

it('only pins detected or natively chosen shell paths, retaining an unavailable choice after restart', async ({
  onTestFinished
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'preferences-shell-'))
  onTestFinished(() => rmSync(dir, { force: true, recursive: true }))
  const ipc = new FakeIpcMain()
  const path = join(dir, 'custom shell')
  const installed = join(dir, 'bash')
  const forbidden = join(dir, 'other')
  const pick = vi
    .fn<() => Promise<string | null>>()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(path)
    .mockResolvedValueOnce(path)
  const available = new Set([installed, forbidden])
  const shells = {
    pick,
    service: new TerminalShellPreferences({
      system: async () => ({ name: 'bash', path: installed }),
      installed: async () => [{ name: 'bash', path: installed }],
      isPath: (p) => isAbsolute(p),
      check: async (p) => (available.has(p) ? { path: p, name: basename(p) } : null)
    })
  }
  const register = () => registerDesktopPreferences(ipc, silentLogger, dir, undefined, shells)
  register()
  const select = (input: unknown) => ipc.invoke('cleancode:select-terminal-shell', {}, input)
  const list = () => ipc.invoke('cleancode:list-terminal-shells', {})
  expect(await list()).toMatchObject({
    ok: true,
    value: { selected: 'auto', system: { path: installed } }
  })
  expect(await select(installed)).toMatchObject({ ok: true, value: 'saved' })
  expect(await select(forbidden)).toMatchObject({ ok: true, value: 'invalid' })
  expect(await select({ path })).toMatchObject({ ok: false })
  expect(await select('bash -c')).toMatchObject({ ok: true, value: 'invalid' })
  expect(await ipc.invoke('cleancode:preferences-update', {}, { shell: forbidden })).toMatchObject({
    ok: false
  })
  expect(await select(null)).toMatchObject({ ok: true, value: 'cancelled' })
  expect(await select(null)).toMatchObject({ ok: true, value: 'invalid' })
  expect(await list()).toMatchObject({ ok: true, value: { selected: installed } })
  available.add(path)
  expect(await select(null)).toMatchObject({ ok: true, value: 'saved' })
  register()
  expect(await list()).toMatchObject({
    ok: true,
    value: { selected: path, options: [{ path: installed }, { path }] }
  })
  expect(await select(path)).toMatchObject({ ok: true, value: 'saved' })
  expect(await ipc.invoke('cleancode:preferences-update', {}, { shell: 'fish' })).toMatchObject({
    ok: false
  })
  available.delete(path)
  register()
  expect(await list()).toMatchObject({ ok: true, value: { selected: path, unavailable: true } })
  expect(await select('auto')).toMatchObject({ ok: true, value: 'saved' })
  expect(await list()).toMatchObject({ ok: true, value: { selected: 'auto', unavailable: false } })
})

it('stores only detected or picked browsers, retains missing paths and reads legacy choices', async ({
  onTestFinished
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'desktop-browser-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'desktop-preferences-v1.json')
  writeFileSync(file, JSON.stringify({ browser: 'chrome', retention: '7' }))
  const ipc = new FakeIpcMain()
  const detected = join(dir, 'Google Chrome')
  const custom = join(dir, 'My Browser')
  const unexpected = join(dir, 'Another program')
  const usable = new Set([detected, custom, unexpected])
  const pick = vi
    .fn<() => Promise<string | null>>()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(join(dir, 'gone'))
    .mockResolvedValueOnce(custom)
  const options = [{ name: 'Google Chrome', path: detected }]
  const browsers = {
    pick,
    service: {
      isPath: isAbsolute,
      list: async (choice: string) => ({
        system: { name: 'Firefox' },
        options,
        selected: choice === 'chrome' ? detected : choice,
        unavailable: choice !== 'system' && choice !== 'chrome' && !usable.has(choice)
      }),
      check: async (path: string) => (usable.has(path) ? { name: basename(path), path } : null)
    }
  }
  const register = () =>
    registerDesktopPreferences(ipc, silentLogger, dir, undefined, undefined, browsers)
  register()
  const list = () => ipc.invoke('cleancode:list-browsers', {})
  const select = (value: unknown) => ipc.invoke('cleancode:select-browser', {}, value)
  expect(await list()).toMatchObject({
    ok: true,
    value: { selected: detected, system: { name: 'Firefox' } }
  })
  expect(await ipc.invoke('cleancode:list-browsers', {}, unexpected)).toMatchObject({ ok: false })
  expect(await select({ path: unexpected })).toMatchObject({ ok: false })
  expect(await select(unexpected)).toMatchObject({ ok: true, value: 'invalid' })
  expect(
    await ipc.invoke('cleancode:preferences-update', {}, { browser: unexpected })
  ).toMatchObject({ ok: false })
  expect(pick).not.toHaveBeenCalled()
  expect(
    await ipc.invoke('cleancode:preferences-update', {}, { browser: 'firefox' })
  ).toMatchObject({ ok: false })
  expect(await select(detected)).toMatchObject({ ok: true, value: 'saved' })
  expect(await select(null)).toMatchObject({ ok: true, value: 'cancelled' })
  expect(await select(null)).toMatchObject({ ok: true, value: 'invalid' })
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
    browser: detected,
    retention: '7'
  })
  expect(await select(null)).toMatchObject({ ok: true, value: 'saved' })
  let finish!: (value: string | null) => void
  pick.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  const choosing = select(null)
  await vi.waitFor(() => expect(pick).toHaveBeenCalledTimes(4))
  expect(await select('system')).toMatchObject({ ok: false })
  expect(await ipc.invoke('cleancode:preferences-update', {}, { browser: 'system' })).toMatchObject(
    { ok: false }
  )
  expect(await ipc.invoke('cleancode:preferences-update', {}, { awake: true })).toMatchObject({
    ok: true
  })
  finish(custom)
  expect(await choosing).toMatchObject({ ok: true, value: 'saved' })
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ browser: custom, awake: true })
  usable.delete(custom)
  register()
  expect(await list()).toMatchObject({ ok: true, value: { selected: custom, unavailable: true } })
  usable.add(custom)
  expect(await list()).toMatchObject({ ok: true, value: { selected: custom, unavailable: false } })
  expect(await select(custom)).toMatchObject({ ok: true, value: 'saved' })
  expect(await select('system')).toMatchObject({ ok: true, value: 'saved' })
  register()
  expect(await list()).toMatchObject({
    ok: true,
    value: { selected: 'system', unavailable: false }
  })
})
