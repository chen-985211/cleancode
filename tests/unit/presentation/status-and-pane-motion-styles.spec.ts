import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const notificationStyles = readStyles('app-features/notifications/notifications.css')
const branchFormStyles = readProjectStyles('project-sidebar-branch-workspace-form.css')
const projectRemovalStyles = readProjectStyles('project-sidebar-project-removal.css')
const applicationSettingsStyles = readStyles('app-features/settings/application-settings.css')

describe('status and pane motion styles', () => {
  it('bounds the notification stack to the canvas even when a drawer occupies the right column', () => {
    const canvasStyles = readStyles('workbench/workbench-canvas.css')
    const surface = readRule(canvasStyles, '.canvas-surface')
    const visibleCanvas = readRule(canvasStyles, '.workbench-canvas__spatial-motion-surface')
    const viewport = readRule(notificationStyles, '.notification-viewport')
    const anchor = readDeclaration(surface, 'anchor-name')
    const widthAnchor = readDeclaration(visibleCanvas, 'anchor-name')
    expect(anchor).toMatch(/^--/)
    expect(widthAnchor).toMatch(/^--/)
    expect(readDeclaration(viewport, 'position-anchor')).toBe(anchor)
    expect(readDeclaration(viewport, 'right')).toContain('anchor(right, 0px)')
    expect(readDeclaration(viewport, 'max-width')).toContain(
      `anchor-size(${widthAnchor} width, 100vw)`
    )
    expect(readDeclaration(viewport, 'max-height')).toContain('anchor-size(height, 100vh)')
  })

  it('keeps every notification on one fixed card geometry and surface', () => {
    const cardRule = readRule(notificationStyles, '.notification-card')
    const bodyRule = readRule(notificationStyles, '.notification-card__body')
    const identityRule = readRule(notificationStyles, '.notification-card__identity')
    const controlRule = readRule(notificationStyles, '.notification-card__expand')
    const controlsRule = readRule(notificationStyles, '.notification-card__controls')
    const viewportRule = readRule(notificationStyles, '.notification-viewport')
    const cardHeight = readDeclaration(cardRule, 'height')

    const stackRule = readRule(notificationStyles, '.notification-stack')
    expect(readDeclaration(viewportRule, 'width')).toBe('max-content')
    expect(readDeclaration(stackRule, 'width')).toBe('248px')
    expect(readDeclaration(stackRule, 'max-width')).toBe('100%')
    expect(viewportRule).toContain('background: transparent;')
    expect(viewportRule).toContain('overflow-y: auto;')
    expect(notificationStyles).not.toContain('.notification-card--compact')
    expect(cardHeight).toBe('var(--notification-card-height)')
    expect(readDeclaration(viewportRule, '--notification-card-height')).toMatch(/^\d+px$/)
    expect(readDeclaration(cardRule, 'min-height')).toBe(cardHeight)
    expect(readDeclaration(cardRule, 'max-height')).toBe(cardHeight)
    expect(cardRule).toContain('border: 1px solid var(--cc-border);')
    expect(cardRule).toContain('background: var(--cc-surface);')
    expect(cardRule).toContain('box-shadow: var(--cc-shadow-xs);')
    expect(cardRule).not.toContain('backdrop-filter')
    expect(bodyRule).toContain('background: transparent;')
    expect(bodyRule).toContain('height: 100%;')
    expect(bodyRule).toContain('min-width: 0;')
    expect(Number.parseFloat(readDeclaration(controlRule, 'min-width'))).toBeGreaterThanOrEqual(24)
    expect(readDeclaration(identityRule, 'width')).toBe(readDeclaration(identityRule, 'height'))
    expect(controlsRule).toContain('flex: 0 0 auto;')
    for (const [, variantRule] of notificationStyles.matchAll(
      /\.notification-card--[\w-]+ \{([^}]+)\}/g
    )) {
      expect(variantRule).not.toMatch(
        /\n\s*(?:[\w-]*height|width|padding|background|border|box-shadow):/
      )
    }
  })

  it('uses finite stack and title transitions without continuous notification animation', () => {
    const stackRule = readRule(notificationStyles, '.notification-stack-item')
    const outgoingRule = readRule(
      notificationStyles,
      ".notification-card__title-layer[data-notification-status-motion-state='outgoing']"
    )

    expect(stackRule).toContain('var(--notification-index)')
    expect(stackRule).toContain('var(--cc-motion-duration-surface)')
    expect(notificationStyles).not.toMatch(/\binfinite\b/)
    expect(outgoingRule).toContain('opacity: 0;')
    expect(outgoingRule).toContain('translate3d(')
    expect(notificationStyles).toContain(
      ".notification-card__title-layer[data-notification-status-motion-state='current']"
    )
  })

  it('anchors the branch workspace surface on either side of its project header', () => {
    const owningProjectCardRule = readRule(
      branchFormStyles,
      '.project-card:has(.branch-workspace-surface)'
    )
    const surfaceRule = readRule(branchFormStyles, '.branch-workspace-surface')
    const above = readRule(branchFormStyles, ".branch-workspace-surface[data-side='top']")
    const raisedSurface = readRule(
      branchFormStyles,
      '.branch-workspace-surface,\n.choice-select-menu.branch-workspace-base-menu'
    )

    expect(owningProjectCardRule).toContain('z-index: 7;')
    expect(surfaceRule).toContain('position: absolute;')
    expect(surfaceRule).toContain('left: 0;')
    expect(surfaceRule).toContain('width: 100%;')
    expect(readDeclaration(surfaceRule, 'top')).toBe('calc(100% + 4px)')
    expect(readDeclaration(above, 'top')).toBe('auto')
    expect(readDeclaration(above, 'bottom')).toBe(readDeclaration(surfaceRule, 'top'))
    expect(raisedSurface).toContain('var(--cc-shadow)')
    expect(surfaceRule).toContain('var(--branch-workspace-motion-opacity, 1)')
    expect(surfaceRule).toContain('var(--branch-workspace-motion-y, 0px)')
    expect(surfaceRule).toContain('var(--branch-workspace-motion-scale, 1)')
    expect(surfaceRule).not.toContain('transition:')
  })

  it('places the portaled project removal confirmation above the sidebar scroll area', () => {
    const surfaceRule = readRule(projectRemovalStyles, '.project-removal-popover')
    expect(surfaceRule).toContain('position: fixed;')
    expect(surfaceRule).toContain('z-index: 200;')
  })

  it('limits full settings travel to 24px on entry and 16px on the shorter exit', () => {
    expect(readStyles('styles/theme.css')).toContain("@import './motion-tokens.css';")
    const motion = readStyles('styles/motion-tokens.css')
    const enter = readRule(
      applicationSettingsStyles,
      ".application-settings-surface[data-surface-motion-state='opening']"
    )
    const exit = readRule(
      applicationSettingsStyles,
      ".application-settings-surface[data-surface-motion-state='closing']"
    )
    expect(enter).toContain('transition-duration: var(--cc-motion-duration-settings-open)')
    expect(motion).toContain('--cc-motion-duration-settings-open: 240ms;')
    expect(enter).toContain('@starting-style')
    expect(enter).toContain('transform: translateY(24px);')
    expect(exit).toContain('transform: translateY(16px);')
    expect(exit).toContain('transition-duration: var(--cc-motion-duration-surface)')
    expect(motion).toContain('--cc-motion-duration-surface: 180ms;')
  })

  it('fades in only the new settings page from just below its final position', () => {
    const entry = readRule(
      applicationSettingsStyles,
      '.application-settings-pane-transition__layer[data-pane-enter]'
    )
    expect(entry).toContain('var(--cc-motion-duration-settings-pane)')
    expect(entry).toContain('var(--cc-easing-enter)')
    const start = readRule(applicationSettingsStyles, '@keyframes settings-pane-enter')
    expect(start).toContain('opacity: 0;')
    expect(start).toContain('transform: translateY(4px);')
  })
})

function readStyles(fileName: string): string {
  return readFileSync(resolve(process.cwd(), 'src', 'presentation', 'app-shell', fileName), 'utf8')
}

function readProjectStyles(fileName: string): string {
  return readFileSync(
    resolve(process.cwd(), 'src/contexts/project/presentation/styles', fileName),
    'utf8'
  )
}

function readRule(styles: string, selector: string): string {
  return `\n${styles}`.split(`\n${selector} {`)[1]?.split('\n}')[0] ?? ''
}

function readDeclaration(rule: string, property: string): string {
  return rule.match(new RegExp(`(?:^|\\n)\\s*${property}: ([^;]+);`))?.[1] ?? ''
}
