import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SettingsHarness } from '../../fixtures/presentation/SettingsHarness'

it('shows the language and current choice without a second line of instructions', () => {
  render(<SettingsHarness initiallyOpen />)
  fireEvent.click(screen.getByRole('button', { name: '通用' }))
  const general = screen.getByRole('region', { name: '通用' })
  expect(within(general).getByRole('button', { name: '语言' })).toHaveTextContent('简体中文')
  expect(general.querySelector('p')).toBeNull()
  expect(within(general).queryByRole('switch')).toBeNull()
})

it('shows general hints only for background mode and a custom browser', async ({
  onTestFinished
}) => {
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const defaults = { shell: 'auto', background: false, awake: false, browser: 'system' }
  vi.stubGlobal('cleancode', {
    preferences: {
      read: async () => defaults,
      update: async (patch: Partial<typeof defaults>) => ({ ...defaults, ...patch })
    }
  })
  render(<SettingsHarness initiallyOpen />)
  fireEvent.click(screen.getByRole('button', { name: '通用' }))
  const pane = screen.getByRole('region', { name: '通用' })
  const general = within(pane)
  expect(general.queryByRole('heading')).toBeNull()
  expect(general.getByRole('button', { name: '语言' })).toBeEnabled()
  const background = general.getByRole('switch', { name: '关闭窗口时转入后台' })
  const browser = general.getByRole('button', { name: '默认浏览器' })
  expect(background).toBeDisabled()
  expect(general.getByRole('switch', { name: 'Agent 工作时防止休眠' })).toBeDisabled()
  expect(browser).toBeDisabled()
  await waitFor(() => expect(browser).toBeEnabled())
  expect(browser).toHaveTextContent('系统默认')
  expect(pane.querySelector('.pref-row p')).toBeNull()
  expect(background).not.toHaveAttribute('aria-describedby')
  fireEvent.click(background)
  await waitFor(() =>
    expect(background).toHaveAccessibleDescription('可从菜单栏或系统托盘重新打开窗口。')
  )
  fireEvent.click(background)
  await waitFor(() => expect(background).not.toHaveAttribute('aria-describedby'))
  fireEvent.click(browser)
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Firefox' }))
  expect(await screen.findByText('不可用时改用系统默认浏览器。')).toBeVisible()
  fireEvent.click(browser)
  fireEvent.click(screen.getByRole('menuitemradio', { name: '系统默认' }))
  await waitFor(() => expect(pane.querySelector('.pref-row p')).toBeNull())
})

it('filters shortcuts by keystroke and changes without editing them', () => {
  render(<SettingsHarness initiallyOpen />)
  const finder = screen.getByRole('switch', { name: '按快捷键搜索' })
  expect(finder).not.toBeChecked()
  expect(screen.getByRole('region', { name: '管理' }).querySelector('p')).toBeNull()
  expect(screen.getByRole('switch', { name: '仅显示已修改的快捷键' })).not.toHaveAttribute(
    'aria-describedby'
  )
  fireEvent.click(finder)
  const keys = screen.getByRole('textbox', { name: '按快捷键搜索' })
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
  expect(finder).not.toBeChecked()
  expect(finder).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: '清除“新建终端”的快捷键' }))
  fireEvent.click(screen.getByRole('switch', { name: '仅显示已修改的快捷键' }))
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
  const lookup = () => screen.getByRole('textbox', { name: '按快捷键搜索' })
  fireEvent.click(screen.getByRole('switch', { name: '按快捷键搜索' }))
  fireEvent.keyDown(lookup(), { key: 't', metaKey: true })
  fireEvent.click(screen.getByRole('switch', { name: '仅显示已修改的快捷键' }))
  click('通用')
  click('快捷键')
  expect(screen.getByRole('switch', { name: '按快捷键搜索' })).not.toBeChecked()
  expect(screen.queryByRole('textbox', { name: '按快捷键搜索' })).toBeNull()
  expect(screen.getByRole('switch', { name: '仅显示已修改的快捷键' })).not.toBeChecked()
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
  const resetSize = '将界面字号恢复为默认值 14 px'
  expect(screen.queryByRole('button', { name: resetSize })).not.toBeInTheDocument()
  click('增大界面字号')
  expect(size).toHaveValue(15)
  const preview = screen.getByRole('img', { name: '画布预览' })
  const contrast = screen.getByRole('slider', { name: '背景对比度' })
  fireEvent.change(contrast, { target: { value: '75' } })
  click(resetSize)
  expect(size).toHaveValue(14)
  expect(size).toHaveFocus()
  expect(screen.queryByRole('button', { name: /恢复为默认值/ })).not.toBeInTheDocument()
  expect(contrast).toHaveValue('75')
  expect(preview).toBeVisible()
})
