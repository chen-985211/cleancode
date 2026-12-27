// @vitest-environment node
import type * as ChildProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import {
  openPreferredBrowser,
  systemBrowsers
} from '../../../src/platform/electron-main/openPreferredBrowser'

const os = vi.hoisted(() => ({
  browser: 'system',
  open: vi.fn(),
  spawn: vi.fn(),
  send: vi.fn(),
  name: vi.fn()
}))
vi.mock('electron', () => ({
  app: { getApplicationNameForProtocol: os.name },
  shell: { openExternal: os.open },
  BrowserWindow: {
    getAllWindows: () => [
      { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: os.send } }
    ]
  }
}))
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof ChildProcess>()),
  spawn: os.spawn
}))
vi.mock('../../../src/platform/electron-main/desktopPreferences', () => ({
  getDesktopPreferences: () => ({ browser: os.browser })
}))

const path = '/Browsers/My Browser.app'
const url = 'https://example.invalid/docs?k=a&b=2#part'
const available = { path, name: 'My Browser' }

beforeEach(() => {
  vi.resetAllMocks()
  os.browser = path
  os.open.mockResolvedValue(undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
})

function spawn(result: 'success' | 'error' | 'failed-open') {
  os.spawn.mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() })
    queueMicrotask(() => {
      if (result === 'error') child.emit('error', new Error('launch unavailable'))
      else {
        child.emit('spawn')
        child.emit('exit', result === 'success' ? 0 : 1)
      }
    })
    return child
  })
}

it('uses the current OS handler directly when requested and never retries a failed default', async () => {
  os.browser = 'system'
  os.open.mockRejectedValueOnce(new Error('no handler'))
  await expect(openPreferredBrowser(url)).rejects.toThrow('no handler')
  expect(os.open).toHaveBeenCalledExactlyOnceWith(url)
  expect(os.spawn).not.toHaveBeenCalled()
  expect(os.send).not.toHaveBeenCalled()
})
it.each(['file:///tmp/test', 'javascript:alert(1)', '--config=malformed', 'https://'])(
  'blocks non-web or invalid destinations before launching %s',
  async (target) => {
    await expect(openPreferredBrowser(target)).rejects.toThrow()
    expect(os.open).not.toHaveBeenCalled()
    expect(os.spawn).not.toHaveBeenCalled()
  }
)
it('opens the exact path with a single URL argument, falls back once on removal and resumes after recovery', async () => {
  const resolve = vi.spyOn(systemBrowsers, 'resolve').mockResolvedValue(available)
  spawn('success')
  await openPreferredBrowser(url)
  expect(os.spawn).toHaveBeenCalledWith(
    process.platform === 'darwin' ? '/usr/bin/open' : path,
    process.platform === 'darwin' ? ['-a', path, url] : [url],
    expect.objectContaining({ stdio: 'ignore' })
  )
  expect(os.open).not.toHaveBeenCalled()
  resolve.mockResolvedValueOnce(null)
  await openPreferredBrowser(url)
  expect(os.open).toHaveBeenCalledExactlyOnceWith(url)
  expect(os.send).toHaveBeenCalledExactlyOnceWith('cleancode:browser-fallback')
  await openPreferredBrowser(url)
  expect(os.spawn).toHaveBeenCalledTimes(2)
  expect(os.open).toHaveBeenCalledTimes(1)
  expect(resolve.mock.calls.map(([choice]) => choice)).toEqual([path, path, path])
})
it('does not report fallback success until default handoff succeeds, or retry the handoff', async () => {
  vi.spyOn(systemBrowsers, 'resolve').mockResolvedValue(available)
  spawn('error')
  os.open.mockRejectedValueOnce(new Error('no handler'))
  await expect(openPreferredBrowser(url)).rejects.toThrow('no handler')
  expect(os.open).toHaveBeenCalledTimes(1)
  expect(os.send).not.toHaveBeenCalled()
  await openPreferredBrowser(url)
  expect(os.open).toHaveBeenCalledTimes(2)
  expect(os.send).toHaveBeenCalledTimes(1)
})
it('handles a failing macOS open helper without treating the later exit of an actual browser as a failed launch', async () => {
  vi.spyOn(systemBrowsers, 'resolve').mockResolvedValue(available)
  spawn('failed-open')
  await openPreferredBrowser(url)
  expect(os.open).toHaveBeenCalledTimes(process.platform === 'darwin' ? 1 : 0)
})

it('reads the native default label, tolerates missing handler details and never opens a URL during discovery', async () => {
  vi.spyOn(systemBrowsers, 'check').mockImplementation(async (candidate) =>
    candidate === path ? available : null
  )
  os.name.mockReturnValueOnce('My Browser.app')
  const menu = await systemBrowsers.list('system')
  expect(menu.system?.name).toBe('My Browser')
  expect(menu.options).toEqual([])
  os.name.mockReturnValueOnce('')
  expect((await systemBrowsers.list('system')).system).toBeNull()
  os.name.mockReturnValueOnce('firefox.desktop')
  expect((await systemBrowsers.list('system')).system).toEqual({ name: 'Firefox' })
  expect(os.open).not.toHaveBeenCalled()
  expect(os.spawn).not.toHaveBeenCalled()
})
