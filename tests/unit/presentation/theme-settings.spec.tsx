import { fireEvent, render, screen } from '@testing-library/react'

import { SettingsHarness } from '../../fixtures/presentation/SettingsHarness'
import { themePreferenceStorageKey } from '../../../src/presentation/app-shell/app-features/settings/themePreference'

interface MutableMediaQueryList extends MediaQueryList {
  matches: boolean
}

describe('theme settings', () => {
  let mediaQuery: MutableMediaQueryList
  let systemThemeListeners: Array<(event: MediaQueryListEvent) => void>

  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    systemThemeListeners = []
    mediaQuery = {
      matches: false,
      media: '(prefers-color-scheme: dark)',
      onchange: null,
      addEventListener: vi.fn((_type, listener) => {
        systemThemeListeners.push(listener as (event: MediaQueryListEvent) => void)
      }),
      removeEventListener: vi.fn((_type, listener) => {
        systemThemeListeners = systemThemeListeners.filter((entry) => entry !== listener)
      }),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) =>
        query === mediaQuery.media
          ? mediaQuery
          : {
              ...mediaQuery,
              matches: false,
              addEventListener: vi.fn(),
              removeEventListener: vi.fn()
            }
      )
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const select = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
  const changeSystemTheme = (matches: boolean) => {
    mediaQuery.matches = matches
    for (const listener of systemThemeListeners) listener({ matches } as MediaQueryListEvent)
  }

  it('follows the system with settings closed and stops listening on unmount', () => {
    const view = render(<SettingsHarness />)
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    changeSystemTheme(true)
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    click('设置')
    click('用户界面')
    expect(screen.getByRole('radio', { name: '跟随系统' })).toBeChecked()
    expect(systemThemeListeners).toHaveLength(1)
    view.unmount()
    expect(systemThemeListeners).toHaveLength(0)
  })

  it('persists an explicit theme across launches and resumes following after switching back', () => {
    const first = render(<SettingsHarness initiallyOpen />)
    click('用户界面')
    select('深色')
    expect(window.localStorage.getItem(themePreferenceStorageKey)).toBe('dark')
    expect(systemThemeListeners).toHaveLength(0)
    first.unmount()
    document.documentElement.removeAttribute('data-theme')
    render(<SettingsHarness />)
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    click('设置')
    click('用户界面')
    expect(screen.getByRole('radio', { name: '深色' })).toBeChecked()
    select('跟随系统')
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    click('返回工作区')
    changeSystemTheme(true)
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  })
})
