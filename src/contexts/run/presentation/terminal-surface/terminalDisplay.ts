import { saveLocalPreference } from '../../../../presentation/shared/localPreferenceWrites'
import type { Terminal } from '@xterm/xterm'
import { defaultFontFamily, restoreTerminalFont, fontDescriptor, fontReady } from './terminalFonts'

export const terminalTypographyDefaults = { size: 13, height: 1.32, spacing: 0 } as const
const cursors = ['bar', 'underline', 'block'] as const
const storageKey = 'cleancode.terminal-display.v1'
const limit = (n: unknown, min: number, max: number, initial: number) =>
  typeof n === 'number' && n >= min && n <= max ? n : initial
function load() {
  let d: Record<string, unknown> = {}
  try {
    d = JSON.parse(localStorage.getItem(storageKey) ?? '{}') ?? {}
  } catch {
    /* Defaults */
  }
  return {
    font: restoreTerminalFont(d.font),
    size: Math.round(limit(d.size, 11, 22, terminalTypographyDefaults.size)),
    height: limit(d.height, 1, 2, terminalTypographyDefaults.height),
    spacing: limit(d.spacing, -1, 3, terminalTypographyDefaults.spacing),
    cursor: cursors.find((c) => c === d.cursor) ?? 'block',
    blink: d.blink !== false,
    ligature: d.ligature === true,
    preview: d.preview !== false
  }
}
let state = load()
const subscribers = new Set<() => void>()
// xterm caches cell metrics. Apply a web font by name only once it can be measured.
function prepareFont(font: string) {
  if (fontReady(font)) return
  void document.fonts.load(fontDescriptor(font)).then(
    () => {
      if (state.font === font) subscribers.forEach((fn) => fn())
    },
    () => {
      // Keep the system fallback if a bundled font fails to load.
    }
  )
}
prepareFont(state.font)
export const display = () => state
export function subscribeDisplay(fn: () => void) {
  subscribers.add(fn)
  return () => {
    subscribers.delete(fn)
  }
}
export function updateDisplay(patch: Partial<typeof state>) {
  const previous = state.font
  state = { ...state, ...patch }
  if (previous !== state.font) prepareFont(state.font)
  saveLocalPreference('terminalDisplay', () =>
    localStorage.setItem(storageKey, JSON.stringify(state))
  )
  subscribers.forEach((fn) => fn())
}
export function displayOptions() {
  return {
    fontFamily:
      state.font === 'system' || !fontReady(state.font)
        ? defaultFontFamily
        : JSON.stringify(state.font) + ', ' + defaultFontFamily,
    fontSize: state.size,
    lineHeight: state.height,
    letterSpacing: state.spacing,
    cursorStyle: state.cursor,
    cursorBlink: state.blink
  }
}
export function operatorRanges(text: string): [number, number][] {
  return Array.from(text.matchAll(/===|!==|=>|->|<-|==|!=|<=|>=|&&|\|\||::|\+\+|--/gu), (m) => [
    m.index,
    m.index + m[0].length
  ])
}
export function watchTerminalDisplay(term: Terminal, onChange: () => void) {
  let joiner: number | undefined
  function render() {
    Object.assign(term.options, displayOptions())
    if (state.ligature && joiner === undefined)
      joiner = term.registerCharacterJoiner(operatorRanges)
    if (!state.ligature && joiner !== undefined) {
      term.deregisterCharacterJoiner(joiner)
      joiner = undefined
    }
    term.refresh(0, term.rows - 1)
  }
  // Both hosts already fit on attachment. Only later preference edits need a new fit.
  render()
  const off = subscribeDisplay(() => {
    render()
    onChange()
  })
  return () => {
    off()
    if (joiner !== undefined) term.deregisterCharacterJoiner(joiner)
  }
}
