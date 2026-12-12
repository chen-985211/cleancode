import { canonicalTerminalPalettes } from '../../../../src/contexts/run/application/dto/TerminalPalette.generated'
import {
  createTerminalColorProjection,
  readCanonicalTerminalTheme
} from '../../../../src/contexts/run/presentation/terminal-surface/terminalTheme'

describe('terminal theme palette', () => {
  it.each(['light', 'dark'] as const)('projects only declared SGR roles from %s', (source) => {
    const display = source === 'light' ? 'dark' : 'light'
    const pair = { role: 'background', dark: 0x3a3d40, light: 0xe8eaeb } as const
    expect(createTerminalColorProjection(source, source, [pair])).toBeNull()
    expect(createTerminalColorProjection(source, display, [pair])).toEqual({
      theme: readCanonicalTerminalTheme(display),
      foreground: new Map(),
      background: new Map([[pair[source], pair[display]]])
    })
  })

  it.each(['light', 'dark'] as const)(
    'preserves the canonical %s terminal chrome with only light ANSI white readability overrides',
    (theme) => {
      const palette = canonicalTerminalPalettes[theme]
      expect(readCanonicalTerminalTheme(theme)).toEqual({
        background: palette.background,
        foreground: palette.foreground,
        cursor: palette.cursor,
        cursorAccent: palette.cursorAccent,
        selectionBackground: palette.selectionBackground,
        ...(theme === 'light' ? { white: palette.white, brightWhite: palette.brightWhite } : {})
      })
    }
  )

  it.each(['light', 'dark'] as const)(
    'keeps ANSI white text readable for the %s source theme',
    (theme) => {
      const palette = readCanonicalTerminalTheme(theme)
      const background = requireColor(palette.background)
      // xterm 6 defaults apply when an ANSI slot is not overridden.
      const whites = [palette.white ?? '#d3d7cf', palette.brightWhite ?? '#eeeeec']

      for (const foreground of whites) {
        expect(colorContrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5)
      }
    }
  )

  it.each(['light', 'dark'] as const)(
    'keeps characters readable inside block cursors for the %s source theme',
    (theme) => {
      const palette = readCanonicalTerminalTheme(theme)
      const cursor = requireColor(palette.cursor)
      const cursorText = requireColor(palette.cursorAccent)

      expect(colorContrastRatio(cursorText, cursor)).toBeGreaterThanOrEqual(4.5)
    }
  )
})

function requireColor(color: string | undefined): string {
  if (!color) throw new Error('Terminal palette is missing a required color.')
  return color
}

function colorContrastRatio(foreground: string, background: string): number {
  const foregroundLuminance = relativeLuminance(foreground)
  const backgroundLuminance = relativeLuminance(background)
  const lighter = Math.max(foregroundLuminance, backgroundLuminance)
  const darker = Math.min(foregroundLuminance, backgroundLuminance)
  return (lighter + 0.05) / (darker + 0.05)
}

function relativeLuminance(color: string): number {
  const channels = [0, 2, 4].map(
    (offset) => Number.parseInt(color.slice(1 + offset, 3 + offset), 16) / 255
  )
  const linearChannels = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  )
  return 0.2126 * linearChannels[0]! + 0.7152 * linearChannels[1]! + 0.0722 * linearChannels[2]!
}
