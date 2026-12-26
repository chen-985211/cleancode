import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'

const mocks = vi.hoisted(() => ({
  prefs: { background: false, minimizeToTray: false, awake: false },
  create: vi.fn(),
  change: () => {},
  app: { on: vi.fn(), removeListener: vi.fn(), name: 'CleanCode' }
}))
vi.mock('electron', () => ({
  app: mocks.app,
  nativeImage: { createFromPath: () => ({ isEmpty: () => false, resize: () => ({}) }) },
  Menu: { buildFromTemplate: vi.fn() },
  Tray: class {
    constructor() {
      return mocks.create()
    }
  },
  powerSaveBlocker: {}
}))
vi.mock('../../../src/platform/electron-main/desktopPreferences', () => ({
  getDesktopPreferences: () => mocks.prefs,
  observeDesktopPreferences: (fn: () => void) => {
    mocks.change = fn
    return () => {}
  }
}))

async function setup(background: boolean, minimizeToTray: boolean) {
  vi.resetModules()
  vi.clearAllMocks()
  const { startBackgroundMode, bindBackgroundClose } =
    await import('../../../src/platform/electron-main/backgroundMode')
  const tray = Object.assign(new EventEmitter(), {
    setToolTip: vi.fn(),
    setContextMenu: vi.fn(),
    destroy: vi.fn(),
    isDestroyed: () => false
  })
  mocks.create.mockReturnValue(tray)
  mocks.prefs = { background, minimizeToTray, awake: false }
  const window = Object.assign(new EventEmitter(), {
    hide: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    restore: vi.fn(),
    isVisible: () => false,
    isMinimized: () => true,
    isDestroyed: () => false
  })
  const stop = startBackgroundMode({
    list: () => [],
    registry: { subscribe: () => () => {} }
  } as unknown as Parameters<typeof startBackgroundMode>[0])
  bindBackgroundClose(window as unknown as BrowserWindow, 'icon.png')
  return { window, tray, stop }
}
it.each([
  [false, false],
  [true, false],
  [false, true],
  [true, true]
])('handles close=%s and minimize=%s independently', async (close, minimize) => {
  const { window, tray, stop } = await setup(close, minimize)
  window.emit('minimize')
  expect(window.hide).toHaveBeenCalledTimes(Number(minimize))
  if (minimize) {
    tray.emit('click')
    expect(window.restore).toHaveBeenCalledTimes(1)
    expect(window.focus).toHaveBeenCalledTimes(1)
  }
  const event = { preventDefault: vi.fn() }
  window.emit('close', event)
  expect(event.preventDefault).toHaveBeenCalledTimes(Number(close))
  expect(window.hide).toHaveBeenCalledTimes(Number(minimize) + Number(close))
  expect(mocks.create).toHaveBeenCalledTimes(Number(close || minimize))
  stop()
  expect(tray.destroy).toHaveBeenCalledTimes(Number(close || minimize))
  window.emit('close', event)
  window.emit('minimize')
  expect(event.preventDefault).toHaveBeenCalledTimes(Number(close))
  expect(window.hide).toHaveBeenCalledTimes(Number(minimize) + Number(close))
})
it('restores a hidden window when its last tray preference is turned off', async () => {
  const { window, tray, stop } = await setup(false, true)
  window.emit('minimize')
  mocks.change()
  expect(tray.destroy).not.toHaveBeenCalled()
  mocks.prefs.minimizeToTray = false
  mocks.change()
  expect(window.show).toHaveBeenCalledOnce()
  expect(tray.destroy).toHaveBeenCalledOnce()
  stop()
})
it('leaves native actions intact if the tray fails or the close was already prevented', async () => {
  const { window, stop } = await setup(true, true)
  mocks.create.mockImplementation(() => {
    throw new Error('No tray')
  })
  const event = { preventDefault: vi.fn() }
  window.emit('close', { ...event, defaultPrevented: true })
  expect(mocks.create).not.toHaveBeenCalled()
  window.emit('minimize')
  window.emit('close', event)
  expect(event.preventDefault).not.toHaveBeenCalled()
  expect(window.hide).not.toHaveBeenCalled()
  expect(window.show).not.toHaveBeenCalled()
  stop()
})
