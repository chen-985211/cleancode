import { isFontFamily, fontProbe } from '../../../../presentation/shared/fonts/localFonts'
// Keep the default stack independent of the fonts shipped with the app.
const defaults = ['SFMono-Regular', 'Cascadia Mono', 'Consolas', 'Liberation Mono', 'Menlo']
export const defaultFontFamily = [...defaults, 'monospace'].join(', ')

const bundled = [
  'Cascadia Code',
  'Fira Code',
  'Geist Mono',
  'Google Sans Code',
  'IBM Plex Mono',
  'Inconsolata',
  'JetBrains Mono',
  'Noto Sans Mono',
  'Reddit Mono',
  'Roboto Mono',
  'Source Code Pro',
  'Space Mono',
  'Victor Mono'
] as const
const local = [
  'Andale Mono',
  'Cascadia Mono',
  'Consolas',
  'Courier New',
  'DejaVu Sans Mono',
  'FiraCode Nerd Font',
  'FiraCode Nerd Font Mono',
  'Hack',
  'Hack Nerd Font',
  'Iosevka',
  'Iosevka Term',
  'JetBrainsMono Nerd Font',
  'JetBrainsMono Nerd Font Mono',
  'LXGW WenKai Mono',
  'Liberation Mono',
  'Lucida Console',
  'Maple Mono',
  'Maple Mono NF CN',
  'Menlo',
  'MesloLGS NF',
  'Monaco',
  'PT Mono',
  'SF Mono',
  'Sarasa Mono SC',
  'Ubuntu Mono'
] as const

export function restoreTerminalFont(value: unknown, probe?: ReturnType<typeof fontProbe>) {
  if (!isFontFamily(value) || value === 'system') return 'system'
  if (bundled.some((name) => name === value)) return value
  // Retain missing fonts so the menu can identify them, but never use a proportional replacement.
  const check = probe ?? (globalThis.document?.fonts ? fontProbe() : undefined)
  return check?.installed(value) && !check.monospace(value) ? 'system' : value
}

export function terminalFontMenu(
  installed: (name: string) => boolean,
  discovered: readonly string[] = []
) {
  const first = defaults.find(installed)
  return {
    defaultName: first === 'SFMono-Regular' ? 'SF Mono' : first,
    choices: [...new Set([...bundled, ...local.filter(installed), ...discovered])]
      .filter((name) => name !== 'system')
      .sort((a, b) => a.localeCompare(b))
  }
}

export function fontDescriptor(font: string) {
  return '600 13px ' + JSON.stringify(font)
}

export function fontReady(font: string) {
  return (
    !globalThis.document?.fonts ||
    !bundled.some((name) => name === font) ||
    document.fonts.check(fontDescriptor(font))
  )
}
