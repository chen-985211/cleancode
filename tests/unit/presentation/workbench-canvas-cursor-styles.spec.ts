import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const workbench = resolve(process.cwd(), 'src/presentation/app-shell/workbench')
const cursorAssetPath = resolve(workbench, 'assets/canvas-pointer.svg')
const canvasRules = readStyleRules('workbench-canvas.css')
const cursorRules = canvasRules.filter((rule) => rule.style.cursor)
const pointer = 'var(--cc-canvas-pointer)'
const pointerTargets = [
  '.react-flow__pane',
  '.react-flow__pane.draggable',
  '.react-flow__pane.dragging',
  '.react-flow__pane.selection',
  '.react-flow__node',
  '.react-flow__node.selectable',
  '.react-flow__node.draggable',
  '.react-flow__node.draggable.dragging',
  '.react-flow__nodesselection-rect',
  '.canvas-drag-label',
  '.terminal-node__header',
  '.terminal-group-node__header',
  '.agent-console__header'
]

describe('workbench canvas cursor styles', () => {
  it('defines the native cursor on the canvas with a hotspot and a default fallback', () => {
    const surface = canvasRules.find(
      (rule) =>
        rule.selectorText === '.canvas-surface' &&
        rule.style.getPropertyValue('--cc-canvas-pointer')
    )
    expect(surface?.style.getPropertyValue('--cc-canvas-pointer')).toMatch(
      /^url\([^)]*canvas-pointer\.svg[^)]*\)\s*\d+\s+\d+,\s*default$/
    )
  })

  it.each(pointerTargets)('uses the canvas pointer for %s without a drag override', (target) => {
    const element = document.createElement('div')
    element.className = target.slice(1).replaceAll('.', ' ')
    const matching = cursorRules.filter((rule) => element.matches(rule.selectorText))
    // React Flow's drag states need explicit selectors even when the base class matches.
    expect(matching.flatMap((rule) => rule.selectorText.split(/[\s(),]+/))).toContain(target)
    for (const rule of matching) expect(rule.style.cursor, rule.selectorText).toBe(pointer)
  })

  it('leaves connection handles, resize controls, terminal content and buttons alone', () => {
    const selectors = cursorRules
      .filter((rule) => rule.style.cursor === pointer)
      .map((rule) => rule.selectorText)
      .join('\n')
    expect(selectors).not.toContain('.react-flow__handle')
    expect(selectors).not.toContain('.react-flow__resize-control')
    expect(selectors).not.toContain('.xterm')
    expect(selectors).not.toMatch(/\bbutton\b/)
  })

  it('keeps template placement on the same cursor instead of switching to a crosshair', () => {
    const placement = readStyleRules('creation/block-template-canvas.css').filter(
      (rule) => rule.selectorText === '.canvas-surface--placing-template' && rule.style.cursor
    )
    expect(placement.map((rule) => rule.style.cursor)).toEqual([pointer])
  })

  it('ships a compact 20px static vector cursor without a DOM-following animation', () => {
    expect(existsSync(cursorAssetPath)).toBe(true)
    const cursorAsset = existsSync(cursorAssetPath) ? readFileSync(cursorAssetPath, 'utf8') : ''

    expect(cursorAsset).toContain('<svg')
    expect(cursorAsset).toContain('width="20" height="20" viewBox="0 0 24 24"')
    expect(cursorAsset).not.toContain('<animate')
  })

  it('uses the compact tailless Spatial paper-plane silhouette', () => {
    const cursorAsset = readFileSync(cursorAssetPath, 'utf8')

    expect(cursorAsset).toContain(
      'd="M3.25 2.9 20.8 9.15c1.05.37 1.08 1.82.05 2.24l-6.48 2.62-2.3 6.55c-.36 1.04-1.8 1.09-2.23.08L2.92 4.91C2.47 3.87 2.2 2.53 3.25 2.9Z"'
    )
    expect(cursorAsset).toContain('stroke-width="1.15"')
    expect(cursorAsset).not.toContain('<filter')
  })
})

function readStyleRules(file: string): CSSStyleRule[] {
  const sheet = new CSSStyleSheet()
  // jsdom retains comments inside :is() in selectorText.
  sheet.replaceSync(readFileSync(resolve(workbench, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''))
  return collect(sheet.cssRules)

  function collect(rules: CSSRuleList): CSSStyleRule[] {
    return [...rules].flatMap((rule) => {
      if (rule instanceof CSSStyleRule) return [rule]
      return rule instanceof CSSGroupingRule ? collect(rule.cssRules) : []
    })
  }
}
