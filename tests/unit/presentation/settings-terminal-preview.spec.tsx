import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  display,
  updateDisplay
} from '../../../src/contexts/run/presentation/terminal-surface/terminalDisplay'
import { translate, type Translate } from '../../../src/presentation/i18n/messages'
import { I18nContext } from '../../../src/presentation/i18n/useI18n'
import { SettingsHarness } from '../../fixtures/presentation/SettingsHarness'

const preview = vi.hoisted(() => ({
  open: vi.fn(),
  write: vi.fn(),
  dispose: vi.fn(),
  refresh: vi.fn()
}))
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    readonly element = document.createElement('div')
    readonly rows = 5
    constructor(readonly options: Record<string, unknown>) {}
    attachCustomWheelEventHandler() {}
    clearSelection() {}
    open(host: HTMLElement) {
      preview.open(this.options)
      host.append(this.element)
    }
    write(message: string) {
      preview.write(message)
      this.element.textContent = message
    }
    refresh() {
      preview.refresh()
    }
    dispose() {
      preview.dispose()
      this.element.remove()
    }
  }
}))

const initial = display()
const fonts = Object.getOwnPropertyDescriptor(document, 'fonts')
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const sample = () => screen.getByText(/pnpm test/)
beforeEach(() => {
  vi.clearAllMocks()
  Object.defineProperty(document, 'fonts', { configurable: true, value: { check: () => true } })
})
afterEach(() => {
  cleanup()
  updateDisplay(initial)
  localStorage.clear()
  if (fonts) Object.defineProperty(document, 'fonts', fonts)
  else Reflect.deleteProperty(document, 'fonts')
})

it('reuses one read-only sample per open settings surface, with live work only while visible', () => {
  const view = render(<SettingsHarness initiallyOpen />)
  expect(preview.open).not.toHaveBeenCalled()
  click('终端')
  const first = sample()
  const options = preview.open.mock.calls[0][0]
  expect(options.disableStdin).toBe(true)
  expect(first).toHaveTextContent('预览通过')
  click('通知')
  expect(first).not.toBeInTheDocument()
  expect(preview.dispose).not.toHaveBeenCalled()
  preview.refresh.mockClear()
  act(() => updateDisplay({ size: 20, cursor: 'bar', blink: false }))
  expect(preview.refresh).not.toHaveBeenCalled()
  click('终端')
  expect(sample()).toBe(first)
  expect(preview.open).toHaveBeenCalledOnce()
  expect(preview.write).toHaveBeenCalledOnce()
  expect(options).toMatchObject({ fontSize: 20, cursorInactiveStyle: 'bar' })
  expect(first.parentElement).toHaveAttribute('data-blink', 'false')
  preview.refresh.mockClear()
  click('增大终端字号')
  expect(preview.refresh).toHaveBeenCalledOnce()
  expect(options.fontSize).toBe(21)
  click('通知')
  const dialog = screen.getByRole('dialog')
  click('返回工作区')
  expect(dialog).toHaveAttribute('data-surface-motion-state', 'closing')
  fireEvent.transitionEnd(dialog, { propertyName: 'opacity' })
  expect(preview.dispose).toHaveBeenCalledOnce()
  click('设置')
  click('终端')
  expect(sample()).not.toBe(first)
  expect(preview.open).toHaveBeenCalledTimes(2)
  view.unmount()
  expect(preview.dispose).toHaveBeenCalledTimes(2)
})

it('reflects theme and language changes made while the preview was detached', async () => {
  const page = (locale: 'zh-CN' | 'en') => {
    const t: Translate = (key, args) => translate(locale, key, args)
    return (
      <I18nContext value={{ locale, t, selectLocale: vi.fn() }}>
        <SettingsHarness initiallyOpen />
      </I18nContext>
    )
  }
  const view = render(page('zh-CN'))
  click('用户界面')
  fireEvent.click(screen.getByRole('radio', { name: '浅色' }))
  click('终端')
  const first = sample()
  const options = preview.open.mock.calls[0][0]
  const light = options.theme.background
  click('用户界面')
  await act(async () => {
    fireEvent.click(screen.getByRole('radio', { name: '深色' }))
  })
  expect(options.theme.background).toBe(light)
  click('终端')
  expect(sample()).toBe(first)
  expect(options.theme.background).not.toBe(light)
  click('通知')
  view.rerender(page('en'))
  click('Terminal')
  expect(sample()).toHaveTextContent('Preview ready')
  expect(sample()).not.toHaveTextContent('预览通过')
  expect(preview.dispose).toHaveBeenCalledOnce()
  const dialog = screen.getByRole('dialog')
  click('Back to workspace')
  expect(dialog).toHaveAttribute('data-surface-motion-state', 'closing')
  fireEvent.transitionEnd(dialog, { propertyName: 'opacity' })
  expect(preview.dispose).toHaveBeenCalledTimes(2)
})
