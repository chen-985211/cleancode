import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  desktopDefaults,
  type BrowserMenu,
  type DesktopPreferenceSnapshot
} from '../../../src/platform/ipc/desktopPreferences'
import { SettingsHarness } from '../../fixtures/presentation/SettingsHarness'

const initial: DesktopPreferenceSnapshot = { ...desktopDefaults, loginItem: 'enabled', awake: true }
const browser = { name: 'Firefox', path: '/Applications/Firefox.app' }
const shell = { name: 'fish', path: '/usr/local/bin/fish' }

function menu(option: typeof browser) {
  return { system: null, options: [option], selected: option.path, unavailable: false }
}

function pending<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => {
    resolve = accept
  })
  return { promise, resolve }
}

function setup() {
  const preferences = {
    read: vi.fn(async () => initial),
    update: vi.fn(async () => initial),
    listBrowsers: vi.fn<() => Promise<BrowserMenu>>(async () => menu(browser)),
    listShells: vi.fn(async () => menu(shell)),
    selectBrowser: vi.fn(async () => 'saved'),
    selectShell: vi.fn(async () => 'saved')
  }
  vi.stubGlobal('cleancode', { preferences })
  return preferences
}

const button = (name: string) => screen.getByRole('button', { name })
const toggle = (name: string) => screen.getByRole('switch', { name })
const click = (name: string) => fireEvent.click(button(name))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('prepares both pickers on settings entry, shares pending reads and restores confirmed values on return', async () => {
  const api = setup()
  const first = pending<DesktopPreferenceSnapshot>()
  const scan = pending<ReturnType<typeof menu>>()
  api.read.mockReturnValueOnce(first.promise)
  api.listShells.mockReturnValueOnce(scan.promise)
  render(<SettingsHarness />)
  expect(api.listBrowsers).not.toHaveBeenCalled()
  expect(api.listShells).not.toHaveBeenCalled()
  click('设置')
  expect(api.read).toHaveBeenCalledOnce()
  expect(api.listBrowsers).toHaveBeenCalledOnce()
  expect(api.listShells).toHaveBeenCalledOnce()
  click('通用')
  await waitFor(() => expect(button('默认浏览器')).toHaveTextContent('Firefox'))
  expect(button('默认浏览器')).toBeEnabled()
  expect(toggle('开机启动')).toBeDisabled()
  click('终端')
  expect(button('默认 Shell')).toBeDisabled()
  expect(button('默认 Shell')).not.toHaveTextContent('系统默认')
  click('返回工作区')
  click('设置')
  click('通用')
  await act(async () => {
    first.resolve(initial)
    scan.resolve(menu(shell))
  })
  expect(toggle('Agent 工作时防止休眠')).toBeChecked()
  click('终端')
  expect(button('默认 Shell')).toHaveTextContent('fish')
  click('通用')
  expect(button('默认浏览器')).toHaveTextContent('Firefox')
  expect(toggle('开机启动')).toBeChecked()
  expect(toggle('开机启动')).toBeEnabled()
  expect(api.read).toHaveBeenCalledOnce()
  expect(api.listBrowsers).toHaveBeenCalledOnce()
  expect(api.listShells).toHaveBeenCalledOnce()
  expect(api.selectShell).not.toHaveBeenCalled()
  expect(api.selectBrowser).not.toHaveBeenCalled()
  expect(api.update).not.toHaveBeenCalled()
})

it('retains confirmed values during stale scans and coalesces menu entry with the background scan', async () => {
  const api = setup()
  const now = vi.spyOn(Date, 'now')
  render(<SettingsHarness initiallyOpen />)
  click('通用')
  await waitFor(() => expect(button('默认浏览器')).toHaveTextContent('Firefox'))
  click('快捷键')
  const next = pending<ReturnType<typeof menu>>()
  api.listBrowsers.mockReturnValueOnce(next.promise)
  now.mockReturnValue(Date.now() + 120_000)
  click('通用')
  expect(button('默认浏览器')).toHaveTextContent('Firefox')
  expect(api.listBrowsers).toHaveBeenCalledTimes(2)
  click('默认浏览器')
  expect(api.listBrowsers).toHaveBeenCalledTimes(2)
  await act(async () => next.resolve(menu({ name: 'Safari', path: '/Applications/Safari.app' })))
  expect(button('默认浏览器')).toHaveTextContent('Safari')
})

it.each([
  ['Safari浏览器', 'Safari'],
  ['Safari 瀏覽器', 'Safari'],
  ['Google Chrome 浏览器', 'Google Chrome'],
  ['Microsoft Edge Browser', 'Microsoft Edge'],
  ['Firefox', 'Firefox'],
  ['Tor Browser', 'Tor Browser']
])(
  'shows the same system browser label on the button and in the menu for %s',
  async (name, label) => {
    const api = setup()
    api.listBrowsers.mockResolvedValue({ ...menu(browser), system: { name }, selected: 'system' })
    render(<SettingsHarness initiallyOpen />)
    click('通用')
    const expected = `系统默认（${label}）`
    await waitFor(() => expect(button('默认浏览器')).toHaveTextContent(expected))
    click('默认浏览器')
    expect(screen.getByRole('menuitemradio', { name: expected })).toBeChecked()
  }
)

it('refreshes browser suggestions when the system default changes and keeps a pinned choice', async () => {
  const api = setup()
  const chrome = { name: 'Google Chrome', path: '/Applications/Google Chrome.app' }
  let system = 'Chrome'
  api.listBrowsers.mockImplementation(async () => ({
    ...menu(browser),
    system: { name: system },
    options: [browser, chrome]
  }))
  render(<SettingsHarness initiallyOpen />)
  click('通用')
  await waitFor(() => expect(button('默认浏览器')).toHaveTextContent(browser.name))
  click('默认浏览器')
  const option = (name: string) => screen.queryByRole('menuitemradio', { name })
  expect(option('系统默认（Chrome）')).toBeVisible()
  expect(option(chrome.name)).toBeNull()

  system = 'Google Chrome Canary'
  fireEvent.focus(window)
  await waitFor(() => expect(option(chrome.name)).toBeVisible())

  system = 'Firefox'
  fireEvent.focus(window)
  await waitFor(() => expect(option('系统默认（Firefox）')).toBeVisible())
  expect(option(browser.name)).toHaveAttribute('aria-checked', 'true')
  expect(option(chrome.name)).toBeVisible()
  expect(api.selectBrowser).not.toHaveBeenCalled()
})

it('keeps unrelated controls usable and ignores stale reads and full snapshots of other switches', async () => {
  const api = setup()
  const first = pending<DesktopPreferenceSnapshot>()
  const second = pending<DesktopPreferenceSnapshot>()
  const refresh = pending<DesktopPreferenceSnapshot>()
  api.update.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  render(<SettingsHarness initiallyOpen />)
  click('通用')
  await waitFor(() => expect(toggle('开机启动')).toBeChecked())
  api.read.mockReturnValueOnce(refresh.promise)
  fireEvent.focus(window)
  const minimize = '最小化到系统托盘'
  const background = '关闭到系统托盘'
  fireEvent.click(toggle(minimize))
  expect(toggle(minimize)).toBeDisabled()
  expect(toggle(background)).toBeEnabled()
  expect(button('默认浏览器')).toBeEnabled()
  fireEvent.click(toggle(background))
  expect(api.update).toHaveBeenCalledTimes(2)
  click('快捷键')
  click('通用')
  expect(toggle(minimize)).toBeDisabled()
  await act(async () => second.resolve({ ...initial, background: true, minimizeToTray: true }))
  expect(toggle(background)).toBeChecked()
  expect(toggle(background)).toBeEnabled()
  await act(async () => {
    first.resolve({ ...initial, minimizeToTray: true })
    refresh.resolve(initial)
  })
  expect(toggle(minimize)).toBeChecked()
  expect(toggle(background)).toBeChecked()
})

it('retries failed preference reads in place and never enables unconfirmed switches', async () => {
  const api = setup()
  api.read.mockRejectedValueOnce(new Error('unavailable'))
  render(<SettingsHarness initiallyOpen />)
  click('通用')
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(toggle('关闭到系统托盘')).toBeDisabled()
  expect(button('默认浏览器')).toBeEnabled()
  click('重试')
  await waitFor(() => expect(toggle('开机启动')).toBeChecked())
  expect(screen.queryByRole('alert')).toBeNull()
  expect(api.read).toHaveBeenCalledTimes(2)
  expect(api.listBrowsers).toHaveBeenCalledOnce()
})

it.each(['browser', 'shell'] as const)(
  'revalidates only the %s menu after a runtime fallback and unsubscribes on unmount',
  async (kind) => {
    const api = setup()
    let fallback!: () => void
    const off = vi.fn()
    const listen = vi.fn((listener: () => void) => {
      fallback = listener
      return off
    })
    Object.assign(
      api,
      kind === 'browser' ? { onBrowserFallback: listen } : { onShellFallback: listen }
    )
    const { unmount } = render(<SettingsHarness initiallyOpen />)
    click(kind === 'browser' ? '通用' : '终端')
    const title = kind === 'browser' ? '默认浏览器' : '默认 Shell'
    const option = kind === 'browser' ? browser : shell
    const scan = kind === 'browser' ? api.listBrowsers : api.listShells
    await waitFor(() => expect(button(title)).toHaveTextContent(option.name))
    scan.mockResolvedValueOnce({ ...menu(option), options: [], unavailable: true })
    expect(listen).toHaveBeenCalledOnce()
    await act(async () => fallback())
    const status = await screen.findByText(/暂时使用系统默认/)
    expect(status).toHaveTextContent(option.name)
    expect(status).not.toHaveTextContent(option.path)
    expect(scan).toHaveBeenCalledTimes(2)
    expect(kind === 'browser' ? api.listShells : api.listBrowsers).toHaveBeenCalledOnce()
    unmount()
    expect(off).toHaveBeenCalledOnce()
  }
)
