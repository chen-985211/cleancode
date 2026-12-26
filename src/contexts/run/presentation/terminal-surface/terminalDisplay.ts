import type { Terminal } from '@xterm/xterm'
export const fonts = [
  'system',
  'Menlo',
  'SF Mono',
  'Monaco',
  'Courier New',
  'Fira Code',
  'JetBrains Mono',
  'Cascadia Code'
] as const
export const terminalTypographyDefaults = { size: 13, height: 1.32, spacing: 0 } as const
const cursors = ['bar', 'underline', 'block'] as const
const storageKey = 'cleancode.terminal-display.v1'
const family = 'SFMono-Regular, Cascadia Mono, Consolas, Liberation Mono, Menlo, monospace'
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
    font: fonts.find((f) => f === d.font) ?? fonts[0],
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
export const display = () => state
export function subscribeDisplay(fn: () => void) {
  subscribers.add(fn)
  return () => {
    subscribers.delete(fn)
  }
}
export function updateDisplay(patch: Partial<typeof state>) {
  state = { ...state, ...patch }
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
  } catch {
    /* In-memory view stays available. */
  }
  subscribers.forEach((fn) => fn())
}
export function displayOptions() {
  return {
    fontFamily: state.font === 'system' ? family : '"' + state.font + '", ' + family,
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
