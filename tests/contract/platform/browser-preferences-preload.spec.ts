import type { DesktopPreferencesApi } from '../../../src/platform/ipc/desktopPreferences'
const bridge = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}))
vi.mock('electron', () => ({ contextBridge: bridge, ipcRenderer: bridge, webUtils: {} }))
import '../../../src/platform/electron-preload/preload'

it('exposes browser discovery, explicit picker intent, and removable fallback notices', async () => {
  const api = bridge.exposeInMainWorld.mock.calls[0]?.[1].preferences as DesktopPreferencesApi
  const menu = { selected: 'system', unavailable: false, system: null, options: [] }
  bridge.invoke
    .mockResolvedValueOnce({ ok: true, value: menu })
    .mockResolvedValueOnce({ ok: true, value: 'cancelled' })
  await expect(api.listBrowsers()).resolves.toEqual(menu)
  await expect(api.selectBrowser(null)).resolves.toBe('cancelled')
  expect(bridge.invoke).toHaveBeenCalledWith('cleancode:list-browsers', undefined)
  expect(bridge.invoke).toHaveBeenCalledWith('cleancode:select-browser', null)
  const listener = vi.fn()
  const stop = api.onBrowserFallback(listener)
  const [channel, handler] = bridge.on.mock.calls.at(-1)!
  expect(channel).toBe('cleancode:browser-fallback')
  handler({}, undefined)
  expect(listener).toHaveBeenCalledOnce()
  stop()
  expect(bridge.removeListener).toHaveBeenCalledWith(channel, handler)
})
