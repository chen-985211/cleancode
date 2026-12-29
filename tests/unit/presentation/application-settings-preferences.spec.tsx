import type { DesktopPreferencesApi } from '../../../src/platform/ipc/desktopPreferences'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SettingsHarness } from '../../fixtures/presentation/SettingsHarness'

it('shows the language and current choice without a second line of instructions', () => {
  render(<SettingsHarness initiallyOpen />)
  fireEvent.click(screen.getByRole('button', { name: '通用' }))
  const general = screen.getByRole('region', { name: '系统' })
  expect(within(general).getByRole('button', { name: '语言' })).toHaveTextContent('简体中文')
  expect(general.querySelector('p')).toBeNull()
  expect(within(general).queryByRole('switch')).toBeNull()
})

it('shows independent tray switches without repeated hints and explains a custom browser', async ({
  onTestFinished
}) => {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  let defaults = {
    shell: 'auto',
    background: false,
    minimizeToTray: false,
    loginItem: 'disabled',
    awake: false,
    browser: 'system'
  }
  vi.stubGlobal('cleancode', {
    preferences: {
      read: async () => defaults,
      listBrowsers: async () => ({
        selected: defaults.browser,
        system: null,
        unavailable: false,
        options: [
          { name: 'Firefox', path: '/Applications/Firefox.app' },
          { name: 'Microsoft Edge', path: '/Applications/Microsoft Edge.app' },
          { name: 'Arc', path: '/Applications/Arc.app' }
        ]
      }),
      selectBrowser: async (path: string) => {
        defaults.browser = path
        return 'saved'
      },
      update: async (patch: Partial<typeof defaults>) => (defaults = { ...defaults, ...patch })
    }
  })
  render(<SettingsHarness initiallyOpen />)
  fireEvent.click(screen.getByRole('button', { name: '通用' }))
  const pane = screen.getByRole('region', { name: '系统' })
  const general = within(pane)
  expect(general.getByRole('heading', { level: 3 })).toHaveTextContent('系统')
  expect(general.getByRole('button', { name: '语言' })).toBeEnabled()
  const minimize = general.getByRole('switch', { name: '最小化到系统托盘' })
  const background = general.getByRole('switch', { name: '关闭到系统托盘' })
  const browser = general.getByRole('button', { name: '默认浏览器' })
  expect(background).toBeDisabled()
  expect(general.getByRole('switch', { name: 'Agent 工作时防止休眠' })).toBeDisabled()
  expect(browser).toBeDisabled()
  await waitFor(() => expect(browser).toBeEnabled())
  expect(browser).toHaveTextContent('系统默认')
  expect(pane.querySelector('.pref-row p')).toBeNull()
  fireEvent.click(minimize)
  await waitFor(() => expect(minimize).toBeChecked())
  expect(background).not.toBeChecked()
  fireEvent.click(background)
  await waitFor(() => expect(background).toBeChecked())
  expect(minimize).toBeChecked()
  expect(pane.querySelector('.pref-row p')).toBeNull()
  expect(browser.querySelector('.choice-select-identity svg')).toHaveAttribute(
    'aria-hidden',
    'true'
  )
  fireEvent.click(browser)
  const edge = screen.getByRole('menuitemradio', { name: 'Microsoft Edge' })
  expect(edge.querySelector('img')).toHaveAttribute('src', expect.stringContaining('edge.png'))
  const arc = screen.getByRole('menuitemradio', { name: 'Arc' })
  expect(arc.querySelector('.choice-select-identity svg')).toHaveAttribute('aria-hidden', 'true')
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Firefox' }))
  await waitFor(() =>
    expect(browser.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringContaining('firefox.png')
    )
  )
  expect(await screen.findByText('不可用时改用系统默认浏览器。')).toBeVisible()
  fireEvent.click(browser)
  fireEvent.click(screen.getByRole('menuitemradio', { name: '系统默认' }))
  await waitFor(() => expect(pane.querySelector('.pref-row p')).toBeNull())
})

it('shows browser icons without paths and keeps the selected installation through removal and recovery', async ({
  onTestFinished
}) => {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const app = { name: 'Safari', path: '/Applications/Safari.app' }
  const other = { name: 'Google Chrome', path: '/Volumes/Work/Google Chrome.app' }
  let selected = 'system'
  let unavailable = false
  const listBrowsers = vi.fn(async () => ({
    system: { name: 'Safari浏览器' },
    selected,
    unavailable,
    options: unavailable ? [app] : [app, other]
  }))
  const selectBrowser = vi.fn<DesktopPreferencesApi['selectBrowser']>(async (path) => {
    if (!path) return 'cancelled'
    selected = path
    return 'saved'
  })
  vi.stubGlobal('cleancode', {
    preferences: {
      read: async () => ({
        browser: selected,
        background: false,
        awake: false,
        minimizeToTray: false,
        loginItem: 'disabled'
      }),
      listBrowsers,
      selectBrowser
    }
  })
  render(<SettingsHarness initiallyOpen />)
  fireEvent.click(screen.getByRole('button', { name: '通用' }))
  const trigger = screen.getByRole('button', { name: '默认浏览器' })
  const systemLabel = '系统默认（Safari）'
  await waitFor(() => expect(trigger).toHaveTextContent(systemLabel))
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  const menu = screen.getByRole('menu', { name: '默认浏览器' })
  expect(menu).toHaveStyle({ width: 'max-content' })
  const automatic = within(menu).getByRole('menuitemradio', { name: systemLabel })
  expect(automatic).toHaveFocus()
  const logo = (element: HTMLElement) => element.querySelector('img')
  expect(logo(trigger)).toHaveAttribute('src', expect.stringContaining('safari.png'))
  expect(logo(automatic)).toHaveAttribute('src', logo(trigger)!.getAttribute('src'))
  expect(within(menu).queryByRole('menuitemradio', { name: app.name })).toBeNull()
  const row = within(menu).getByRole('menuitemradio', { name: other.name })
  expect(logo(row)).toHaveAttribute('src', expect.stringContaining('chrome.png'))
  expect(logo(row)).toHaveAttribute('alt', '')
  expect(menu).not.toHaveTextContent(other.path)
  expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(2)
  expect(screen.queryByText('Firefox')).toBeNull()
  fireEvent.keyDown(menu, { key: 'Escape' })
  expect(trigger).toHaveFocus()
  fireEvent.click(trigger)
  const chrome = () => screen.getByRole('menuitemradio', { name: other.name })
  fireEvent.click(chrome())
  await waitFor(() => expect(trigger).toHaveTextContent('Google Chrome'))
  expect(selectBrowser).toHaveBeenCalledWith(other.path)
  fireEvent.click(trigger)
  expect(chrome()).toHaveAttribute('aria-checked', 'true')
  expect(screen.queryByRole('menuitemradio', { name: app.name })).toBeNull()
  expect(logo(trigger)).toHaveAttribute('src', logo(chrome())!.getAttribute('src'))
  fireEvent.click(screen.getByRole('menuitem', { name: '自定义浏览器…' }))
  await waitFor(() => expect(selectBrowser).toHaveBeenLastCalledWith(null))
  expect(trigger).toHaveTextContent('Google Chrome')
  expect(screen.queryByRole('alert')).toBeNull()
  selectBrowser.mockResolvedValueOnce('invalid')
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('menuitem', { name: '自定义浏览器…' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('请选择浏览器应用')
  expect(trigger).toHaveTextContent('Google Chrome')
  unavailable = true
  fireEvent.focus(window)
  const status = await screen.findByText(/暂时使用系统默认浏览器/)
  expect(status).toHaveAttribute('role', 'status')
  expect(status).toHaveTextContent(other.name)
  expect(status).not.toHaveTextContent(other.path)
  expect(trigger).toHaveTextContent(/^Google Chrome$/)
  fireEvent.click(trigger)
  expect(chrome()).toBeDisabled()
  expect(logo(chrome())).toHaveAttribute('src', expect.stringContaining('chrome.png'))
  unavailable = false
  fireEvent.focus(window)
  await waitFor(() => expect(chrome()).toBeEnabled())
  expect(trigger).toHaveTextContent('Google Chrome')
  expect(screen.queryByText(/暂时使用系统默认浏览器/)).toBeNull()
  expect(selectBrowser).toHaveBeenCalledTimes(3)
})

it('retries a failed browser scan and identifies an unavailable legacy choice by name', async ({
  onTestFinished
}) => {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const listBrowsers = vi
    .fn(async () => ({ system: null, selected: 'chrome', options: [], unavailable: true }))
    .mockRejectedValueOnce(new Error('scan'))
  vi.stubGlobal('cleancode', {
    preferences: {
      read: async () => ({
        browser: 'chrome',
        background: false,
        awake: false,
        minimizeToTray: false,
        loginItem: 'disabled'
      }),
      listBrowsers
    }
  })
  render(<SettingsHarness initiallyOpen />)
  fireEvent.click(screen.getByRole('button', { name: '通用' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('无法获取可用的浏览器')
  const trigger = screen.getByRole('button', { name: '默认浏览器' })
  fireEvent.click(trigger)
  await waitFor(() => expect(trigger).toHaveTextContent('Google Chrome'))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('menuitemradio', { name: 'Google Chrome' })).toBeDisabled()
  expect(screen.getByRole('menuitemradio', { name: '系统默认' })).toBeEnabled()
})

it('shows the confirmed login state, handles rejection and refreshes on focus', async ({
  onTestFinished
}) => {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const preferences = {
    loginItem: 'disabled',
    background: true,
    minimizeToTray: false,
    awake: false,
    browser: 'system'
  }
  const update = vi.fn(async () => ({ ...preferences }))
  vi.stubGlobal('cleancode', {
    preferences: {
      read: async () => ({ ...preferences }),
      update,
      listBrowsers: async () => ({
        selected: 'system',
        system: null,
        options: [],
        unavailable: false
      })
    }
  })
  render(<SettingsHarness initiallyOpen />)
  fireEvent.click(screen.getByRole('button', { name: '通用' }))
  const launch = screen.getByRole('switch', { name: '开机启动' })
  await waitFor(() => expect(launch).toBeEnabled())
  expect(launch).not.toBeChecked()
  expect(update).not.toHaveBeenCalled()
  fireEvent.click(launch)
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(update).toHaveBeenCalledWith({ openAtLogin: true })
  expect(launch).not.toBeChecked()
  preferences.loginItem = 'enabled'
  fireEvent.click(launch)
  await waitFor(() => expect(launch).toBeChecked())
  expect(screen.queryByRole('alert')).toBeNull()
  preferences.loginItem = 'disabled'
  fireEvent.click(launch)
  await waitFor(() => expect(launch).not.toBeChecked())
  expect(update).toHaveBeenLastCalledWith({ openAtLogin: false })
  for (const [state, hint] of [
    ['development', '仅打包版可用'],
    ['requires-approval', '请在系统设置中允许登录时打开'],
    ['blocked', '已在系统启动应用中禁用'],
    ['unavailable', '系统暂不支持或无法访问']
  ]) {
    preferences.loginItem = state
    fireEvent.focus(window)
    await waitFor(() => expect(launch).toHaveAccessibleDescription(hint))
    expect(launch).toBeDisabled()
    expect(launch).not.toBeChecked()
    expect(screen.getByRole('switch', { name: '关闭到系统托盘' })).toBeEnabled()
  }
  preferences.loginItem = 'enabled'
  fireEvent.focus(window)
  await waitFor(() => expect(launch).toBeChecked())
  expect(launch).toBeEnabled()
  expect(launch).not.toHaveAttribute('aria-describedby')
  expect(update).toHaveBeenCalledTimes(3)
})

it('filters shortcuts by keystroke and changes without editing them', () => {
  render(<SettingsHarness initiallyOpen />)
  const finder = screen.getByRole('button', { name: '按快捷键搜索' })
  expect(finder).toHaveAttribute('aria-pressed', 'false')
  expect(screen.queryByRole('region', { name: '管理' })).toBeNull()
  expect(screen.getByRole('button', { name: '仅看已修改' })).not.toHaveAttribute('aria-describedby')
  fireEvent.click(finder)
  const keys = screen.getByRole('searchbox', { name: '按快捷键搜索' })
  expect(keys).toHaveFocus()
  expect(keys).toHaveAttribute('placeholder', '按下要查找的组合键')
  fireEvent.keyDown(keys, {
    key: 't',
    metaKey: true
  })
  expect(screen.queryByRole('button', { name: '修改“新建 Agent”快捷键' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '清除搜索' }))
  expect(keys).toHaveFocus()
  fireEvent.keyDown(keys, { key: 'Escape' })
  expect(finder).toHaveAttribute('aria-pressed', 'false')
  expect(finder).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: '清除“新建终端”的快捷键' }))
  fireEvent.click(screen.getByRole('button', { name: '仅看已修改' }))
  expect(screen.getByRole('button', { name: '修改“新建终端”快捷键' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '修改“新建 Agent”快捷键' })).toBeNull()
})

it('preserves independent event channels and do not disturb across navigation', () => {
  render(<SettingsHarness initiallyOpen />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  click('通知')
  expect(screen.queryByText('选择每种情况下如何提醒你。')).not.toBeInTheDocument()
  const filters = within(screen.getByRole('region', { name: '通知过滤' }))
  expect(filters.getByRole('switch', { name: '应用在前台时暂停系统通知' })).toBeEnabled()
  expect(filters.getByRole('switch', { name: '屏蔽当前工作区的通知' })).toBeEnabled()
  expect(screen.getByRole('checkbox', { name: '工作流运行成功 · 系统' })).toBeEnabled()
  expect(screen.getByRole('checkbox', { name: '工作流运行失败 · 系统' })).toBeEnabled()
  expect(screen.getByRole('switch', { name: '勿扰模式' })).toHaveAccessibleDescription(
    '暂停系统通知和声音，保留应用内消息。'
  )
  expect(screen.getAllByRole('checkbox')).toHaveLength(18)
  const toggle = () => screen.getByRole('checkbox', { name: 'Agent 等待输入 · 声音' })
  expect(toggle()).not.toBeChecked()
  fireEvent.click(toggle())
  fireEvent.click(screen.getByRole('switch', { name: '勿扰模式' }))
  click('通用')
  click('通知')
  expect(toggle()).toBeChecked()
  expect(screen.getByRole('switch', { name: '勿扰模式' })).toBeChecked()
})

it('leaves shortcut search and recording behind when switching pages', () => {
  render(<SettingsHarness initiallyOpen />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const lookup = () => screen.getByRole('searchbox', { name: '按快捷键搜索' })
  fireEvent.click(screen.getByRole('button', { name: '按快捷键搜索' }))
  fireEvent.keyDown(lookup(), { key: 't', metaKey: true })
  fireEvent.click(screen.getByRole('button', { name: '仅看已修改' }))
  click('通用')
  click('快捷键')
  expect(screen.getByRole('button', { name: '按快捷键搜索' })).toHaveAttribute(
    'aria-pressed',
    'false'
  )
  expect(screen.getByRole('searchbox', { name: '搜索快捷键' })).toHaveValue('')
  expect(screen.getByRole('button', { name: '仅看已修改' })).toHaveAttribute(
    'aria-pressed',
    'false'
  )
  click('修改“新建终端”快捷键')
  click('通用')
  click('快捷键')
  expect(screen.getByRole('button', { name: '修改“新建终端”快捷键' })).toHaveAttribute(
    'aria-pressed',
    'false'
  )
})

it('keeps a single category heading alongside Settings when the page changes', () => {
  render(<SettingsHarness initiallyOpen />)
  const dialog = screen.getByRole('dialog', { name: '设置' })
  const title = within(dialog).getByRole('heading', { level: 1, name: '设置' })
  const path = title.parentElement!
  for (const name of ['通用', '用户界面', '通知', '终端']) {
    fireEvent.click(within(dialog).getByRole('button', { name }))
    expect(path).toHaveTextContent(`设置/${name}`)
    expect(path).toContainElement(within(dialog).getByRole('heading', { name, level: 2 }))
    expect(within(dialog).getAllByRole('heading', { level: 2 })).toHaveLength(1)
    expect(within(dialog).getByRole('button', { current: 'page' })).toHaveAccessibleName(name)
  }
})

it('groups appearance, canvas and TODO controls on one user interface page', () => {
  render(<SettingsHarness initiallyOpen />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  click('通用')
  expect(screen.getByRole('heading', { name: '通用' })).toBeVisible()
  click('用户界面')
  expect(
    screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
  ).toEqual(['外观', '画布', 'TODO'])
  expect(screen.queryByText('界面间距')).not.toBeInTheDocument()
  expect(screen.queryByText('界面动画')).not.toBeInTheDocument()
  expect(screen.getByRole('radiogroup', { name: '拖放到 Agent 时' })).toBeVisible()
  const theme = within(screen.getByRole('radiogroup', { name: '主题' }))
  const system = theme.getByRole('radio', { name: '跟随系统' })
  const dark = theme.getByRole('radio', { name: '深色' })
  expect(theme.getAllByRole('radio')).toHaveLength(3)
  fireEvent.click(dark)
  expect(dark).toBeChecked()
  fireEvent.click(system)
  expect(system).toBeChecked()
  expect(dark).not.toBeChecked()
  const size = screen.getByRole('spinbutton', { name: '界面字号' })
  const resetSize = '将界面字号恢复为默认值 13 px'
  const uiStep = () => document.documentElement.style.getPropertyValue('--ui-step')
  expect(size).toHaveValue(13)
  expect(uiStep()).toBe('-1px')
  expect(screen.queryByRole('button', { name: resetSize })).not.toBeInTheDocument()
  click('增大界面字号')
  expect(size).toHaveValue(14)
  expect(uiStep()).toBe('0px')
  const preview = screen.getByRole('img', { name: '画布预览' })
  const contrast = screen.getByRole('slider', { name: '背景对比度' })
  fireEvent.change(contrast, { target: { value: '75' } })
  click(resetSize)
  expect(size).toHaveValue(13)
  expect(uiStep()).toBe('-1px')
  expect(size).toHaveFocus()
  expect(screen.queryByRole('button', { name: /恢复为默认值/ })).not.toBeInTheDocument()
  expect(contrast).toHaveValue('75')
  expect(preview).toBeVisible()
})

function pendingFontList() {
  let resolve!: (families: { family: string }[]) => void
  const promise = new Promise<{ family: string }[]>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function fontPermission(state: PermissionState) {
  const previous = Object.getOwnPropertyDescriptor(navigator, 'permissions')
  const status = Object.assign(new EventTarget(), { state })
  const query = vi.fn(async () => status)
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query } })
  return {
    query,
    revoke() {
      status.state = 'denied'
      status.dispatchEvent(new Event('change'))
    },
    restore() {
      if (previous) Object.defineProperty(navigator, 'permissions', previous)
      else Reflect.deleteProperty(navigator, 'permissions')
    }
  }
}

it('searches local interface families, supports keyboard selection and restores the default', async ({
  onTestFinished
}) => {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const permission = fontPermission('prompt')
  onTestFinished(permission.restore)
  const query = vi.fn(async () => [
    { family: 'Sample Sans' },
    { family: 'Sample Sans' },
    { family: 'Webdings' },
    { family: 'Wingdings 2' },
    { family: 'Demo Serif' }
  ])
  vi.stubGlobal('queryLocalFonts', query)
  render(<SettingsHarness initiallyOpen />)
  fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
  const trigger = screen.getByRole('button', { name: '界面字体' })
  await waitFor(() => expect(permission.query).toHaveBeenCalledTimes(1))
  expect(query).not.toHaveBeenCalled()
  fireEvent.click(trigger)
  const search = screen.getByRole('searchbox', { name: '搜索字体' })
  expect(search).toHaveFocus()
  expect(await screen.findAllByRole('menuitemradio', { name: 'Sample Sans' })).toHaveLength(1)
  expect(screen.queryAllByRole('menuitemradio', { name: /Webdings|Wingdings/ })).toHaveLength(0)
  fireEvent.change(search, { target: { value: 'saMPle s' } })
  expect(screen.queryByRole('menuitemradio', { name: 'Demo Serif' })).toBeNull()
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(trigger).toHaveFocus()
  expect(trigger).toHaveTextContent('Sample Sans')
  expect(JSON.parse(localStorage.getItem('cleancode.interface.v1')!).font).toBe('Sample Sans')
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('menuitemradio', { name: /^默认/ }))
  expect(trigger).toHaveTextContent('Geist')
})

it('keeps font search usable while the local list is pending without a false empty state', async ({
  onTestFinished
}) => {
  const fonts = pendingFontList()
  const query = vi.fn(() => fonts.promise)
  const permission = fontPermission('granted')
  onTestFinished(permission.restore)
  vi.stubGlobal('queryLocalFonts', query)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  render(<SettingsHarness initiallyOpen />)
  fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
  const trigger = screen.getByRole('button', { name: '界面字体' })
  fireEvent.click(trigger)
  const menu = within(screen.getByRole('menu', { name: '界面字体' }))
  const input = menu.getByRole('searchbox')
  expect(menu.getByRole('menuitemradio', { name: '系统默认' })).toBeEnabled()
  fireEvent.change(input, { target: { value: 'later' } })
  expect(menu.queryByText('未找到字体')).toBeNull()
  expect(menu.getByRole('status')).toHaveTextContent('正在读取字体')
  expect(input).toHaveFocus()
  fonts.resolve([{ family: 'Later Sans' }, { family: 'Other Sans' }])
  expect(await menu.findByRole('menuitemradio', { name: 'Later Sans' })).toBeEnabled()
  expect(menu.queryByRole('status')).toBeNull()
  expect(menu.queryByRole('menuitemradio', { name: 'Other Sans' })).toBeNull()
  expect(input).toHaveFocus()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(trigger).toHaveFocus()
  expect(trigger).toHaveTextContent('Later Sans')
  expect(query).toHaveBeenCalledTimes(1)
})

it.for(['用户界面', '终端'])(
  'prepares both font lists on settings entry before visiting %s first',
  async (first, { onTestFinished }) => {
    const query = vi.fn(async () => [{ family: 'Local Mono' }, { family: 'Local Sans ' + first }])
    const permission = fontPermission('granted')
    onTestFinished(permission.restore)
    vi.stubGlobal('queryLocalFonts', query)
    const measured = new Set<string>()
    const checkedDefault = vi.fn()
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      font: '',
      measureText(this: { font: string }, text: string) {
        measured.add(this.font)
        if (this.font.includes('Menlo')) checkedDefault()
        return { width: this.font.includes('Local Mono') || text === 'W' ? 20 : 12 }
      }
    } as unknown as CanvasRenderingContext2D)
    onTestFinished(() => {
      context.mockRestore()
      vi.unstubAllGlobals()
    })
    render(<SettingsHarness />)
    expect(query).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    await waitFor(() => expect(query).toHaveBeenCalledTimes(1))
    expect(permission.query).toHaveBeenCalledWith({ name: 'local-fonts' })
    await waitFor(() =>
      expect([...measured].some((font) => font.includes('Local Sans'))).toBe(true)
    )
    expect(checkedDefault).toHaveBeenCalled()
    const checks = checkedDefault.mock.calls.length
    for (const pane of [first, first === '终端' ? '用户界面' : '终端', '终端']) {
      fireEvent.click(screen.getByRole('button', { name: pane }))
      fireEvent.click(
        screen.getByRole('button', { name: pane === '终端' ? '终端字体' : '界面字体' })
      )
      expect(screen.getByRole('menuitemradio', { name: 'Local Mono' })).toBeEnabled()
      expect(Boolean(screen.queryByRole('menuitemradio', { name: 'Local Sans ' + first }))).toBe(
        pane !== '终端'
      )
      expect(screen.queryByText('正在读取字体…')).toBeNull()
      fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })
      fireEvent.click(
        screen.getByRole('button', { name: pane === '终端' ? '终端字体' : '界面字体' })
      )
      expect(screen.getByRole('menuitemradio', { name: 'Local Mono' })).toBeEnabled()
      fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })
      fireEvent.click(screen.getByRole('button', { name: '返回工作区' }))
      fireEvent.click(screen.getByRole('button', { name: '设置' }))
    }
    expect(query).toHaveBeenCalledTimes(1)
    expect(checkedDefault).toHaveBeenCalledTimes(checks)
  }
)

it('shares a pending font query across closing and reopening settings', async ({
  onTestFinished
}) => {
  const permission = fontPermission('granted')
  onTestFinished(permission.restore)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const fonts = pendingFontList()
  const query = vi.fn(() => fonts.promise)
  vi.stubGlobal('queryLocalFonts', query)
  render(<SettingsHarness initiallyOpen />)
  await waitFor(() => expect(query).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: '返回工作区' }))
  fireEvent.click(screen.getByRole('button', { name: '设置' }))
  fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
  fireEvent.click(screen.getByRole('button', { name: '界面字体' }))
  fonts.resolve([{ family: 'Local Family' }])
  expect(await screen.findByRole('menuitemradio', { name: 'Local Family' })).toBeEnabled()
  expect(query).toHaveBeenCalledTimes(1)
})

it('retries a failed read and removes cached names immediately when access is revoked', async ({
  onTestFinished
}) => {
  const permission = fontPermission('granted')
  onTestFinished(permission.restore)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const query = vi
    .fn(async () => [{ family: 'Retry Family' }])
    .mockRejectedValueOnce(new Error('Unavailable'))
  vi.stubGlobal('queryLocalFonts', query)
  render(<SettingsHarness initiallyOpen />)
  await waitFor(() => expect(query).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
  const trigger = screen.getByRole('button', { name: '界面字体' })
  fireEvent.click(trigger)
  expect(await screen.findByRole('menuitemradio', { name: 'Retry Family' })).toBeEnabled()
  expect(query).toHaveBeenCalledTimes(2)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Retry' } })
  act(() => permission.revoke())
  await waitFor(() =>
    expect(screen.queryByRole('menuitemradio', { name: 'Retry Family' })).toBeNull()
  )
  expect(screen.getByRole('searchbox')).toHaveValue('Retry')
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })
  fireEvent.click(trigger)
  expect(screen.getByRole('menuitemradio', { name: '系统默认' })).toBeEnabled()
  expect(query).toHaveBeenCalledTimes(2)
})

it('discards an in-flight font list after the permission is revoked', async ({
  onTestFinished
}) => {
  const permission = fontPermission('granted')
  onTestFinished(permission.restore)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const fonts = pendingFontList()
  const query = vi.fn(() => fonts.promise)
  vi.stubGlobal('queryLocalFonts', query)
  render(<SettingsHarness initiallyOpen />)
  await waitFor(() => expect(query).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: '用户界面' }))
  fireEvent.click(screen.getByRole('button', { name: '界面字体' }))
  await act(async () => {
    permission.revoke()
    fonts.resolve([{ family: 'Stale Family' }])
    await fonts.promise
  })
  expect(screen.queryByRole('menuitemradio', { name: 'Stale Family' })).toBeNull()
  expect(screen.getByRole('menuitemradio', { name: '系统默认' })).toBeEnabled()
  expect(screen.queryByText('正在读取字体…')).toBeNull()
})

it('refreshes installed fonts on focus without replacing the open search or losing confirmed names on failure', async ({
  onTestFinished
}) => {
  const permission = fontPermission('granted')
  onTestFinished(permission.restore)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const next = pendingFontList()
  const query = vi
    .fn(async () => [{ family: 'Local Old' }])
    .mockResolvedValueOnce([{ family: 'Local Old' }])
    .mockRejectedValueOnce(new Error('offline'))
    .mockReturnValueOnce(next.promise)
  vi.stubGlobal('queryLocalFonts', query)
  render(<SettingsHarness initiallyOpen />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  click('用户界面')
  click('界面字体')
  expect(await screen.findByRole('menuitemradio', { name: 'Local Old' })).toBeEnabled()
  const box = screen.getByRole('searchbox')
  fireEvent.change(box, { target: { value: 'Local' } })
  await act(async () => {
    fireEvent.focus(window)
  })
  expect(query).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('menuitemradio', { name: 'Local Old' })).toBeEnabled()
  fireEvent.focus(window)
  fireEvent.focus(window)
  expect(query).toHaveBeenCalledTimes(3)
  expect(screen.queryByText('正在读取字体…')).toBeNull()
  expect(screen.getByRole('menuitemradio', { name: 'Local Old' })).toBeEnabled()
  await act(async () => next.resolve([{ family: 'Local New' }]))
  expect(await screen.findByRole('menuitemradio', { name: 'Local New' })).toBeEnabled()
  expect(screen.queryByRole('menuitemradio', { name: 'Local Old' })).toBeNull()
  expect(box).toHaveValue('Local')
  expect(box).toHaveFocus()
})
