import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { SettingsHarness } from '../../fixtures/presentation/SettingsHarness'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { localePreferenceStorageKey } from '../../../src/presentation/i18n/localePreference'
import { useApplicationShortcutPreference } from '../../../src/presentation/app-shell/app-features/shortcuts/useApplicationShortcutPreference'
import { shortcutBindingsStorageKey } from '../../../src/presentation/app-shell/app-features/shortcuts/applicationShortcutPreference'
import { useCanvasNodeFocusPreference } from '../../../src/presentation/app-shell/app-features/settings/useCanvasNodeFocusPreference'
import { useTerminalWorkflowBuildPreference } from '../../../src/presentation/app-shell/app-features/settings/useTerminalWorkflowBuildPreference'

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const toggle = (name: string) => screen.getByRole('switch', { name })
const notice = () => screen.getByRole('alert')
const retry = () => fireEvent.click(within(notice()).getByRole('button', { name: '重试' }))
function blockStorage() {
  return vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
    throw new Error('disk full')
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

it('keeps language changes effective and provides the retry in the selected language', () => {
  render(
    <I18nProvider initialLocale="zh-CN">
      <SettingsHarness initiallyOpen />
    </I18nProvider>
  )
  click('通用')
  const write = blockStorage()
  click('语言')
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'English' }))
  expect(screen.getByRole('button', { name: 'Language' })).toHaveTextContent('English')
  expect(notice()).toHaveTextContent(/this session/)
  write.mockRestore()
  click('Retry')
  expect(localStorage.getItem(localePreferenceStorageKey)).toBe('en')
  expect(screen.queryByRole('alert')).toBeNull()
})

it('keeps the latest unsaved value per group and retries only the visible preferences', () => {
  render(<SettingsHarness initiallyOpen />)
  click('用户界面')
  const write = blockStorage()
  fireEvent.click(screen.getByRole('radio', { name: '深色' }))
  expect(screen.getByRole('radio', { name: '深色' })).toHaveAttribute('aria-checked', 'true')
  const slider = screen.getByRole('slider', { name: '背景对比度' })
  fireEvent.change(slider, { target: { value: '60' } })
  fireEvent.change(slider, { target: { value: '73' } })
  expect(notice()).toHaveTextContent('仅本次生效')
  expect(notice()).toHaveTextContent('主题')
  click('通知')
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(toggle('勿扰模式'))
  click('用户界面')
  expect(screen.getByRole('slider', { name: '背景对比度' })).toHaveValue('73')
  write.mockRestore()
  fireEvent.click(screen.getByRole('radio', { name: '浅色' }))
  expect(notice()).not.toHaveTextContent('主题')
  retry()
  expect(JSON.parse(localStorage.getItem('cleancode.interface.v1')!).contrast).toBe(123)
  expect(localStorage.getItem('cleancode.alerts.v1')).toBeNull()
  click('通知')
  expect(toggle('勿扰模式')).toBeChecked()
  retry()
  expect(JSON.parse(localStorage.getItem('cleancode.alerts.v1')!).quiet).toBe(true)
  expect(screen.queryByRole('alert')).toBeNull()
})

it('retains terminal and TODO changes across panes and can recover after repeated errors', () => {
  render(<SettingsHarness initiallyOpen />)
  click('用户界面')
  const write = blockStorage()
  fireEvent.click(screen.getByRole('radio', { name: '直接发送' }))
  expect(notice()).toHaveTextContent('仅本次生效')
  click('终端')
  fireEvent.click(toggle('选中即复制'))
  fireEvent.click(toggle('光标闪烁'))
  retry()
  expect(notice()).toHaveTextContent('仅本次生效')
  write.mockRestore()
  retry()
  expect(JSON.parse(localStorage.getItem('cleancode.terminal-input.v1')!).copy).toBe(true)
  expect(localStorage.getItem('cleancode.terminal-display.v1')).not.toBeNull()
  click('用户界面')
  expect(screen.getByRole('radio', { name: '直接发送' })).toHaveAttribute('aria-checked', 'true')
  retry()
  expect(localStorage.getItem('cleancode.todo.agent-drop-mode')).toBe('send')
})

it('isolates canvas, workflow and shortcut write failures and only saves the latest bindings', () => {
  render(<SettingsHarness initiallyOpen />)
  const { result } = renderHook(() => ({
    canvas: useCanvasNodeFocusPreference(),
    workflow: useTerminalWorkflowBuildPreference(),
    shortcuts: useApplicationShortcutPreference('mac')
  }))
  const write = blockStorage()
  act(() => {
    result.current.canvas.changeNodeFocusMode('preserve-view')
    result.current.workflow.changeTerminalWorkflowBuildMode('simultaneous')
    result.current.shortcuts.changeBinding('openSettings', null)
    result.current.shortcuts.changeBinding('createTerminal', null)
  })
  expect(notice()).toHaveTextContent('快捷键')
  write.mockRestore()
  retry()
  expect(JSON.parse(localStorage.getItem(shortcutBindingsStorageKey)!).bindings).toMatchObject({
    openSettings: null,
    createTerminal: null
  })
  click('终端')
  retry()
  expect(
    JSON.parse(localStorage.getItem('cleancode.terminal-workflow-build-preference')!).mode
  ).toBe('simultaneous')
  click('用户界面')
  retry()
  expect(JSON.parse(localStorage.getItem('cleancode.canvas-node-focus-preference')!).mode).toBe(
    'preserve-view'
  )
})
