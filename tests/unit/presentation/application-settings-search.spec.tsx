import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { I18nContext } from '../../../src/presentation/i18n/useI18n'
import { translate, type Translate } from '../../../src/presentation/i18n/messages'
import * as shortcuts from '../../../src/presentation/app-shell/app-features/shortcuts/applicationShortcuts'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { SettingsHarness } from '../../fixtures/presentation/SettingsHarness'

const button = (name: string) => screen.getByRole('button', { name })
function search(value: string) {
  const input = screen.getByRole('combobox', { name: '搜索设置' })
  act(() => input.focus())
  fireEvent.change(input, { target: { value } })
  return input
}

it('finds settings across pages without navigating until confirmed, then focuses the matching row', async () => {
  render(<SettingsHarness initiallyOpen />)
  const input = search('字体')
  expect(screen.getByRole('heading', { name: '快捷键' })).toBeVisible()
  const matches = within(screen.getByRole('listbox'))
  expect(matches.getByRole('option', { name: '界面字体' })).toBeVisible()
  expect(matches.getByRole('option', { name: '终端字体' })).toBeVisible()
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(screen.getByRole('listbox')).toBeVisible()
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  const selected = screen.getByRole('option', { selected: true })
  expect(input).toHaveAttribute('aria-activedescendant', selected.id)
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(input).toHaveValue('')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(button('终端')).toHaveAttribute('aria-current', 'page')
  await waitFor(() => expect(document.activeElement).toContainElement(button('终端字体')))
  expect(document.activeElement).not.toBe(document.body)
})

it('locates the default Agent selector without opening its menu', async () => {
  render(<SettingsHarness initiallyOpen />)
  search('默认 Agent')
  fireEvent.click(screen.getByRole('option', { name: '默认 Agent' }))
  const selector = await screen.findByRole('button', { name: '默认 Agent' })
  await waitFor(() => expect(document.activeElement).toContainElement(selector))
  expect(document.activeElement).not.toBe(document.body)
  expect(selector).toHaveAttribute('aria-expanded', 'false')
})

it('clears results with Escape without leaving the page or clearing local filters', () => {
  render(<SettingsHarness initiallyOpen />)
  const local = screen.getByRole('searchbox', { name: '搜索快捷键' })
  fireEvent.change(local, { target: { value: '新建' } })
  const input = search('不存在的设置')
  expect(screen.getByText('未找到相关设置')).toBeVisible()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(input).toHaveValue('')
  expect(local).toHaveValue('新建')
  expect(button('快捷键')).toHaveAttribute('aria-current', 'page')
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('reveals a command even when the current shortcut filters hide it and never starts editing', () => {
  render(<SettingsHarness initiallyOpen />)
  fireEvent.click(button('仅看已修改'))
  expect(screen.queryByRole('button', { name: '修改“新建终端”快捷键' })).toBeNull()
  search('新建终端')
  fireEvent.click(screen.getByRole('option', { name: '新建终端' }))
  expect(button('仅看已修改')).toHaveAttribute('aria-pressed', 'false')
  const edit = button('修改“新建终端”快捷键')
  expect(edit).toHaveAttribute('aria-pressed', 'false')
  expect(document.activeElement).toContainElement(edit)
  expect(document.activeElement).not.toBe(document.body)
})

it('matches aliases and categories without indexing user input', async () => {
  render(
    <SettingsHarness initiallyOpen workspaceDefaultsSettings={<div>secret-project-title</div>} />
  )
  search('自启动')
  expect(screen.getByRole('option', { name: '开机启动' })).toBeVisible()
  search('secret-project-title')
  expect(screen.queryByRole('option')).toBeNull()
  search('工作区')
  await act(async () => {
    fireEvent.click(screen.getByRole('option', { name: '工作区' }))
  })
  expect(button('工作区')).toHaveAttribute('aria-current', 'page')
  const page = screen.getByText('secret-project-title')
  expect(page).toBeVisible()
  expect(document.activeElement).toContainElement(page)
  expect(document.activeElement).not.toBe(document.body)
})

it('supports English search, ignores case and whitespace, and isolates shortcut groups', () => {
  render(
    <I18nProvider initialLocale="en">
      <SettingsHarness initiallyOpen />
    </I18nProvider>
  )
  const input = screen.getByRole('combobox', { name: 'Search settings' })
  fireEvent.change(input, { target: { value: '  TERMINAL   font ' } })
  expect(screen.getByRole('option', { name: 'Terminal font' })).toBeVisible()
  fireEvent.keyDown(input, { key: 'Escape' })
  const local = screen.getByRole('searchbox', { name: 'Search shortcuts' })
  fireEvent.change(local, { target: { value: 'TermiNAL' } })
  expect(screen.getByText('New terminal')).toBeVisible()
  expect(screen.queryByText('Open settings')).toBeNull()
  fireEvent.click(button('Application'))
  expect(screen.queryByText('New terminal')).toBeNull()
  fireEvent.click(button('All'))
  expect(screen.getByText('New terminal')).toBeVisible()
})

it('switches between name and keystroke search in place without changing a binding', () => {
  render(<SettingsHarness initiallyOpen platform="other" />)
  const local = screen.getByRole('searchbox', { name: '搜索快捷键' })
  fireEvent.change(local, { target: { value: '侧边栏' } })
  expect(screen.queryByText('新建终端')).toBeNull()
  const toggle = button('按快捷键搜索')
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-pressed', 'true')
  expect(local).toHaveFocus()
  fireEvent.keyDown(local, { key: 't', ctrlKey: true })
  expect(local).toHaveValue('Ctrl T')
  expect(button('修改“新建终端”快捷键')).toHaveTextContent('CtrlT')
  expect(screen.queryByText('切换侧边栏')).toBeNull()
  fireEvent.keyDown(local, { key: 'Escape' })
  expect(local).toHaveAttribute('aria-label', '搜索快捷键')
  expect(local).toHaveValue('')
  expect(screen.getByText('切换侧边栏')).toBeVisible()
})

it('offers an exact category first and leaves search from the keyboard without changing the pane', () => {
  render(<SettingsHarness initiallyOpen />)
  const input = search('终端')
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('终端')
  fireEvent.click(screen.getByRole('button', { name: '清除搜索' }))
  expect(input).toHaveFocus()
  expect(button('快捷键')).toHaveAttribute('aria-current', 'page')
})

it('opens the compact search and returns focus to its trigger on Escape', ({ onTestFinished }) => {
  vi.stubGlobal('matchMedia', (media: string) =>
    Object.assign(new EventTarget(), { matches: media === '(max-width: 680px)' })
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  render(<SettingsHarness initiallyOpen />)
  const trigger = button('搜索设置')
  fireEvent.click(trigger)
  const input = search('终端 字间距')
  expect(input).toHaveFocus()
  expect(screen.getByRole('option', { name: '字间距' })).toBeVisible()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(trigger).toHaveFocus()
  expect(screen.queryByRole('combobox', { name: '搜索设置' })).toBeNull()
  expect(screen.getByRole('heading', { name: '快捷键' })).toBeInTheDocument()
})

it('does not let an asynchronous result steal back focus from a later search', async () => {
  const loading = <div aria-busy="true" />
  const { rerender } = render(<SettingsHarness initiallyOpen workspaceDefaultsSettings={loading} />)
  search('分支名前缀')
  fireEvent.click(screen.getByRole('option', { name: '分支名前缀' }))
  expect(button('工作区')).toHaveAttribute('aria-current', 'page')
  const input = search('字体')
  await act(async () => {
    rerender(
      <SettingsHarness
        initiallyOpen
        workspaceDefaultsSettings={<div data-setting="settings.creation.prefix">prefix</div>}
      />
    )
  })
  expect(input).toHaveFocus()
  expect(screen.getByRole('option', { name: '界面字体' })).toBeVisible()
})

it('finds visible groups and notification channels without toggling their checkboxes', async () => {
  render(<SettingsHarness initiallyOpen />)
  search('画布')
  expect(screen.getByRole('option', { name: '画布' })).toBeVisible()
  search('系统')
  expect(screen.getByRole('option', { name: '系统' })).toBeVisible()
  const input = search('通知 声音')
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('通知渠道')
  fireEvent.keyDown(input, { key: 'Enter' })
  const channels = await screen.findByRole('region', { name: '通知渠道' })
  await waitFor(() => expect(channels).toHaveFocus())
  expect(
    within(channels).getByRole('checkbox', { name: 'Agent 等待输入 · 声音' })
  ).not.toBeChecked()
})

it('keeps Escape inside a search field when the clear button has keyboard focus', () => {
  render(<SettingsHarness initiallyOpen />)
  const global = search('光标')
  const clear = button('清除搜索')
  act(() => clear.focus())
  fireEvent.keyDown(clear, { key: 'Escape' })
  expect(global).toHaveFocus()
  expect(global).toHaveValue('')
  const local = screen.getByRole('searchbox', { name: '搜索快捷键' })
  fireEvent.change(local, { target: { value: '新建' } })
  const clearLocal = button('清除搜索')
  act(() => clearLocal.focus())
  fireEvent.keyDown(clearLocal, { key: 'Escape' })
  expect(local).toHaveFocus()
  expect(local).toHaveValue('')
})

it('prepares built-in search labels on focus and reuses them until the language changes', () => {
  const zh = vi.fn<Translate>((key, args) => translate('zh-CN', key, args))
  const en = vi.fn<Translate>((key, args) => translate('en', key, args))
  const view = (locale: 'zh-CN' | 'en') => (
    <I18nContext value={{ locale, t: locale === 'en' ? en : zh, selectLocale: vi.fn() }}>
      <SettingsHarness initiallyOpen />
    </I18nContext>
  )
  const { rerender } = render(view('zh-CN'))
  const reads = () => zh.mock.calls.filter(([key]) => key === 'settings.search.startup').length
  expect(reads()).toBe(0)
  const input = screen.getByRole('combobox', { name: '搜索设置' })
  act(() => input.focus())
  expect(reads()).toBe(1)
  search('自启动')
  expect(screen.getByRole('option', { name: '开机启动' })).toHaveAccessibleDescription('通用')
  search('字体')
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  fireEvent.keyDown(input, { key: 'Escape' })
  const dialog = screen.getByRole('dialog')
  fireEvent.click(button('返回工作区'))
  fireEvent.transitionEnd(dialog, { propertyName: 'opacity' })
  expect(input).not.toBeInTheDocument()
  fireEvent.click(button('设置'))
  search('终端 字体')
  expect(reads()).toBe(1)
  rerender(view('en'))
  expect(screen.queryByRole('option')).toBeNull()
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'TeRMiNAL  font' } })
  expect(screen.getByRole('option', { name: 'Terminal font' })).toHaveAccessibleDescription(
    'Terminal'
  )
  expect(en.mock.calls.filter(([key]) => key === 'settings.search.startup')).toHaveLength(1)
})

it('leaves shortcut work dormant until needed and reuses the command labels while filtering and recording', ({
  onTestFinished
}) => {
  const defaults = vi.spyOn(shortcuts, 'getDefaultApplicationShortcutBindings')
  onTestFinished(() => {
    defaults.mockRestore()
  })
  const t = vi.fn<Translate>((key, args) => translate('zh-CN', key, args))
  const reads = () =>
    t.mock.calls.filter(([key]) => key === 'settings.shortcuts.command.createTerminal').length
  const view = (platform: 'mac' | 'other') => (
    <I18nContext value={{ locale: 'zh-CN', t, selectLocale: vi.fn() }}>
      <SettingsHarness platform={platform} />
    </I18nContext>
  )
  const { rerender } = render(view('mac'))
  expect(reads()).toBe(0)
  expect(defaults).not.toHaveBeenCalled()
  fireEvent.click(button('设置'))
  const local = screen.getByRole('searchbox', { name: '搜索快捷键' })
  fireEvent.change(local, { target: { value: '新建' } })
  fireEvent.change(local, { target: { value: '新建终端' } })
  fireEvent.click(button('修改“新建终端”快捷键'))
  expect(reads()).toBe(1)
  expect(defaults).toHaveBeenCalledOnce()
  rerender(view('other'))
  expect(defaults).toHaveBeenLastCalledWith('other')
  fireEvent.keyDown(button('修改“新建终端”快捷键'), { key: 'J', ctrlKey: true })
  expect(button('修改“新建终端”快捷键')).toHaveTextContent('CtrlJ')
  fireEvent.click(button('通知'))
  t.mockClear()
  defaults.mockClear()
  rerender(view('mac'))
  expect(reads()).toBe(0)
  expect(defaults).not.toHaveBeenCalled()
})
