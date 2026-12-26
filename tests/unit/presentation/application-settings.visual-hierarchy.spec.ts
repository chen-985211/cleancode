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
  it('keeps the breadcrumb and back button outside the scrolling content', () => {
    const header = readRule('.application-settings-header')
    const navigation = readRule('.application-settings-navigation')
    const content = readRule('.application-settings-content')
    expect(header).toContain('background: var(--settings-sidebar)')
    expect(navigation).toContain('background: var(--settings-sidebar)')
    expect(content).toContain('background: var(--settings-page)')
    const breadcrumb = readRule('.application-settings-breadcrumb')
    expect(breadcrumb).toContain('grid-area: path')
    expect(breadcrumb).toContain('padding-inline: var(--settings-gutter)')
    expect(content).toContain('grid-area: content')
    expect(content).toContain('overflow: clip')
    expect(readRule('.application-settings-surface::before')).toContain(
      'height: var(--settings-safe-top)'
    )
    expect(readRule('.application-settings-surface:has(.application-settings-picker)')).toContain(
      "grid-template-areas: 'back path' 'content content'"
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
    expect(layer).toContain('grid-template-columns: minmax(0, var(--settings-column-width))')
    expect(layer).toContain('padding: var(--settings-gutter)')
    const surface = readRule('.application-settings-surface')
    expect(surface).toContain('--settings-column-width: 880px')
    expect(surface).toContain('--settings-gutter: 20px')
  })
})
