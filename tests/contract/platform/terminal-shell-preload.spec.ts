import type { DesktopPreferencesApi } from '../../../src/platform/ipc/desktopPreferences'
const bridge = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}))
vi.mock('electron', () => ({ contextBridge: bridge, ipcRenderer: bridge, webUtils: {} }))
import '../../../src/platform/electron-preload/preload'

it('exposes shell discovery, explicit picker intent, and removable fallback notices', async () => {
  const api = bridge.exposeInMainWorld.mock.calls[0]?.[1].preferences as DesktopPreferencesApi
  const menu = { selected: 'auto', unavailable: false, system: null, options: [] }
  bridge.invoke
    .mockResolvedValueOnce({ ok: true, value: menu })
    .mockResolvedValueOnce({ ok: true, value: 'cancelled' })
  await expect(api.listShells()).resolves.toEqual(menu)
  await expect(api.selectShell(null)).resolves.toBe('cancelled')
  expect(bridge.invoke).toHaveBeenCalledWith('cleancode:list-terminal-shells', undefined)
  expect(bridge.invoke).toHaveBeenCalledWith('cleancode:select-terminal-shell', null)
  const listener = vi.fn()
  const stop = api.onShellFallback(listener)
  const [channel, handler] = bridge.on.mock.calls.at(-1)!
  expect(channel).toBe('cleancode:terminal-shell-fallback')
  handler({}, undefined)
  expect(listener).toHaveBeenCalledOnce()
  stop()
  expect(bridge.removeListener).toHaveBeenCalledWith(channel, handler)
})

it('requests a native terminal paste without passing clipboard contents through IPC', async () => {
  const api = bridge.exposeInMainWorld.mock.calls[0][1] as NonNullable<Window['cleancode']>
  bridge.invoke.mockResolvedValueOnce({ ok: true, value: undefined })
  await api.requestTerminalPaste()
  expect(bridge.invoke).toHaveBeenLastCalledWith('cleancode:request-terminal-paste', undefined)
})
