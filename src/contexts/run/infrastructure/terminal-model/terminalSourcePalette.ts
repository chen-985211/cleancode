import { canonicalTerminalPalettes } from '../../application/dto/TerminalPalette.generated'
import type { TerminalSourceTheme } from '../../domain/aggregates/TerminalSession'

export function createTerminalOscColorResponse(
  code: 10 | 11,
  theme: TerminalSourceTheme,
  override?: string
): string {
  const palette = canonicalTerminalPalettes[theme]
  const color = override ?? (code === 10 ? palette.foreground : palette.background)
  const hash = color.startsWith('#')
  const width = (color.length - 1) / 3
  const channels = hash
    ? [0, 1, 2].map((i) => color.slice(1 + i * width, 1 + (i + 1) * width))
    : color.slice(4).split('/')
  const rgb = channels.map((channel) => {
    // XParseColor left-aligns #RGB components but scales rgb:r/g/b to the full range.
    const byte = hash
      ? parseInt(channel.padEnd(2, '0').slice(0, 2), 16)
      : Math.round((parseInt(channel, 16) * 255) / (16 ** channel.length - 1))
    return byte.toString(16).padStart(2, '0').repeat(2)
  })
  return `\u001b]${code};rgb:${rgb.join('/')}\u001b\\`
}
