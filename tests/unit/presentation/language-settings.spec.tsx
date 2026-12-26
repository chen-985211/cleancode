import { fireEvent, render, screen } from '@testing-library/react'

import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { localePreferenceStorageKey } from '../../../src/presentation/i18n/localePreference'
import { GeneralSettingsPane } from '../../../src/presentation/app-shell/app-features/settings/InterfacePreferences'
import { WorkbenchToolbar } from '../../../src/presentation/app-shell/workbench/toolbar/WorkbenchToolbar'

describe('language settings', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.lang = ''
    delete document.documentElement.dataset.locale
  })

  it('opens a compact single-choice menu with the current locale selected', () => {
    renderLanguageSettings('zh-CN')

    const trigger = screen.getByRole('button', { name: '语言' })
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(trigger)

    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const menu = screen.getByRole('menu', { name: '语言' })
    expect(menu).toBeInTheDocument()
    expect(menu).toHaveAttribute('data-surface-spring-preset', 'directional-menu')
    expect(screen.getByRole('menuitemradio', { name: '简体中文' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    expect(screen.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute(
      'aria-checked',
      'false'
    )
    expect(menu).toHaveFocus()
  })

  it('switches immediately, persists the choice, closes, and returns focus', () => {
    renderLanguageSettings('zh-CN')

    fireEvent.click(screen.getByRole('button', { name: '语言' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'English' }))

    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(window.localStorage.getItem(localePreferenceStorageKey)).toBe('en')
    expect(document.documentElement).toHaveAttribute('lang', 'en')
    expect(document.documentElement).toHaveAttribute('data-locale', 'en')
    expect(screen.getByRole('button', { name: 'Language' })).toHaveFocus()
  })

  it('supports arrow-key selection and Escape focus restoration', () => {
    renderLanguageSettings('zh-CN')

    const trigger = screen.getByRole('button', { name: '语言' })
    fireEvent.click(trigger)

    const chineseOption = screen.getByRole('menuitemradio', { name: '简体中文' })
    fireEvent.keyDown(chineseOption, { key: 'ArrowDown' })
    expect(screen.getByRole('menuitemradio', { name: 'English' })).toHaveFocus()

    fireEvent.keyDown(screen.getByRole('menuitemradio', { name: 'English' }), { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('dismisses on an outside press and reuses the menu during its exit', () => {
    renderLanguageSettings('zh-CN')
    const trigger = screen.getByRole('button', { name: '语言' })
    fireEvent.click(trigger)
    const menu = screen.getByRole('menu', { name: '语言' })
    fireEvent.pointerDown(document.body)
    fireEvent.click(document.body)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(menu).toHaveAttribute('inert')
    fireEvent.click(trigger)
    expect(screen.getByRole('menu', { name: '语言' })).toBe(menu)
    expect(menu).not.toHaveAttribute('inert')
  })

  it('renders representative workbench actions in English', () => {
    render(
      <I18nProvider initialLocale="en">
        <WorkbenchToolbar
          isDesktopRuntime
          hasWorkbench
          isTerminalGroupSelectionMode={false}
          selectedTerminalGroupCandidateCount={0}
          canCreateTerminalGroup={false}
          shortcutTooltips={{
            createAgent: 'New Agent (Ctrl+Shift+A)'
          }}
          onCreateWorkspaceAgent={vi.fn()}
          onCreateTerminalGroup={vi.fn()}
          onCancelTerminalGroupSelection={vi.fn()}
        />
      </I18nProvider>
    )

    const toolbar = screen.getByRole('toolbar', { name: 'Workbench toolbar' })
    expect(toolbar).toHaveTextContent('New Agent')
    expect(toolbar).not.toHaveTextContent('New terminal')
    expect(toolbar).not.toHaveTextContent('New group')
  })
})

function renderLanguageSettings(initialLocale: 'zh-CN' | 'en'): void {
  render(
    <I18nProvider initialLocale={initialLocale}>
      <GeneralSettingsPane />
    </I18nProvider>
  )
}
