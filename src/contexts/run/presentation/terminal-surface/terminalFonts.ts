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

export const fonts = ['system', ...bundled, ...local] as const
export type TerminalFont = (typeof fonts)[number]

export function terminalFontMenu(installed: (name: string) => boolean) {
  const first = defaults.find(installed)
  return {
    defaultName: first === 'SFMono-Regular' ? 'SF Mono' : first,
    choices: [...bundled, ...local.filter(installed)].sort()
  }
}

export function fontDescriptor(font: TerminalFont) {
  return `600 13px "${font}"`
}

export function fontReady(font: TerminalFont) {
  return (
    !globalThis.document?.fonts ||
    !bundled.some((name) => name === font) ||
    document.fonts.check(fontDescriptor(font))
  )
}
