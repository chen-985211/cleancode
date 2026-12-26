import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const applicationSettingsStyles = readFileSync(
  resolve(
    process.cwd(),
    'src/presentation/app-shell/app-features/settings/application-settings.css'
  ),
  'utf8'
)
function readRule(selector: string): string {
  return applicationSettingsStyles.split(`${selector} {`)[1]?.split('}')[0] ?? ''
}

describe('application settings visual hierarchy', () => {
  it('keeps the title safe from desktop controls and aligned with the navigation surface', () => {
    const header = readRule('.application-settings-header')
    const navigation = readRule('.application-settings-navigation')
    const content = readRule('.application-settings-content')
    expect(header).toContain('background: var(--settings-sidebar)')
    expect(navigation).toContain('background: var(--settings-sidebar)')
    expect(content).toContain('background: var(--settings-page)')
    expect(content).toContain('padding-top: var(--settings-safe-top)')
    expect(content).toContain('overflow: clip')
    expect(readRule('.application-settings-surface::before')).toContain(
      'height: var(--settings-safe-top)'
    )
    expect(readRule('.application-settings-picker + .application-settings-content')).toContain(
      'padding-top: 0'
    )
    expect(readRule('.application-settings-surface--mac .application-settings-header')).toContain(
      'var(--cc-window-controls-height)'
    )
    expect(readRule(".application-settings-navigation button[aria-current='page']")).not.toContain(
      'box-shadow'
    )
  })

  it('gives each transition layer its own scroll viewport and centered column', () => {
    const layer = readRule('.application-settings-pane-transition__layer')
    expect(layer).toContain('overflow-y: auto')
    expect(layer).toContain('scrollbar-gutter: stable')
    expect(layer).toContain('justify-content: center')
    expect(layer).toContain('grid-template-columns: minmax(0, 820px)')
  })
})
