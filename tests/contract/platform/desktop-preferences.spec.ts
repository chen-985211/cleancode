import { registerStorageHandlers } from '../../../src/platform/electron-main/storageHandlers'
import { mkdtempSync, rmSync } from 'node:fs'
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
