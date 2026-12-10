import type { IColorProjection, ITheme } from '@xterm/xterm'

import { canonicalTerminalPalettes } from '../../application/dto/TerminalPalette.generated'
import type { TerminalSourceTheme } from '../../domain/aggregates/TerminalSession'

export interface TerminalColorPair {
  readonly role: 'foreground' | 'background'
  readonly dark: number
  readonly light: number
}

export function readCanonicalTerminalSearchTheme(theme: TerminalSourceTheme): {
  readonly active: string
  readonly border: string
  readonly match: string
} {
  return readTerminalSearchThemeVariables(document.documentElement, (variable) =>
    variable.replace('--cc-terminal-', `--cc-terminal-${theme}-`)
  )
}

function readTerminalSearchThemeVariables(
  root: HTMLElement,
  resolveVariable: (variable: string) => string
): {
  readonly active: string
  readonly border: string
  readonly match: string
} {
  const styles = getComputedStyle(root)
  return {
    active: styles.getPropertyValue(resolveVariable('--cc-terminal-search-active')).trim(),
    border: styles.getPropertyValue(resolveVariable('--cc-terminal-search-border')).trim(),
    match: styles.getPropertyValue(resolveVariable('--cc-terminal-search-match')).trim()
  }
}

export function readCanonicalTerminalTheme(theme: TerminalSourceTheme): ITheme {
  const { background, foreground, cursor, cursorAccent, selectionBackground } =
    canonicalTerminalPalettes[theme]
  // Native ANSI whites disappear on a light background.
  // Keep the existing readable white slots there; xterm owns all remaining ANSI colors.
  return {
    background,
    foreground,
    cursor,
    cursorAccent,
    selectionBackground,
    ...(theme === 'light'
      ? {
          white: canonicalTerminalPalettes.light.white,
          brightWhite: canonicalTerminalPalettes.light.brightWhite
        }
      : {})
  }
}

export function createTerminalColorProjection(
  source: TerminalSourceTheme,
  display: TerminalSourceTheme,
  pairs?: readonly TerminalColorPair[]
): IColorProjection | null {
  if (source === display) return null

  const foreground = new Map<number, number>()
  const background = new Map<number, number>()
  for (const pair of pairs ?? []) {
    const colors = pair.role === 'foreground' ? foreground : background
    colors.set(pair[source], pair[display])
  }
  return { theme: readCanonicalTerminalTheme(display), foreground, background }
}

export function readTerminalSourceTheme(
  root: HTMLElement = document.documentElement
): TerminalSourceTheme {
  return root.dataset.theme === 'light' ? 'light' : 'dark'
}
