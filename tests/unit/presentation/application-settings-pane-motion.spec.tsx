import { render } from '@testing-library/react'
import { ApplicationSettingsPaneTransition } from '../../../src/presentation/app-shell/app-features/settings/ApplicationSettingsPaneTransition'
import type { ApplicationSettingsPane } from '../../../src/presentation/app-shell/app-features/settings/applicationSettingsPaneMotion'
import { motionPreferenceStore } from '../../../src/presentation/shared/motion/motionPreference'

function page(pane: ApplicationSettingsPane, label: string) {
  return (
    <ApplicationSettingsPaneTransition activePane={pane}>
      <button>{label}</button>
    </ApplicationSettingsPaneTransition>
  )
}

describe('application settings pane motion', () => {
  it('skips opening, animates category changes in either direction and keeps same-page edits in place', () => {
    const { container, rerender, getByRole } = render(page('general', 'Language'))
    const current = () =>
      container.querySelector('[data-application-settings-pane-role="current"]')!
    expect(current()).not.toHaveAttribute('data-pane-enter')

    rerender(page('appearance', 'Theme'))
    const appearance = current()
    expect(appearance).toHaveAttribute('data-pane-enter')
    const control = getByRole('button')
    control.focus()
    rerender(page('appearance', 'Light'))
    expect(current()).toBe(appearance)
    expect(control).toHaveFocus()

    rerender(page('general', 'Language'))
    expect(appearance).not.toBeInTheDocument()
    expect(current()).toHaveAttribute('data-pane-enter')
  })

  it('switches immediately without a lingering page when motion is disabled', () => {
    const reduced = vi.spyOn(motionPreferenceStore, 'getSnapshot').mockReturnValue(true)
    try {
      const { container, rerender } = render(page('general', 'Language'))
      rerender(page('terminal', 'Shell'))
      expect(container).toHaveTextContent(/^Shell$/)
      expect(container.querySelector('[data-pane-enter]')).toBeNull()
    } finally {
      reduced.mockRestore()
    }
  })
})
