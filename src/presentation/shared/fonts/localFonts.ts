// Font family names are data, not a CSS stack. Quote each name even when it contains a comma.
export function isFontFamily(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= 256 &&
    name === name.trim() &&
    // These legacy icon fonts replace ordinary Latin letters, including their own menu labels.
    !/^(?:Webdings|Wingdings(?: [23])?)$/i.test(name) &&
    !Array.from(name).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
}

export async function localFontFamilies(): Promise<string[]> {
  const host = window as Window & { queryLocalFonts?: () => Promise<readonly { family: string }[]> }
  if (!host.queryLocalFonts) return []
  try {
    const records = await host.queryLocalFonts()
    return [...new Set(records.map((record) => record.family).filter(isFontFamily))].sort((a, b) =>
      a.localeCompare(b)
    )
  } catch {
    // The user can deny font access. The built-in choices still work.
    return []
  }
}

export function fontProbe() {
  const ctx = document.createElement('canvas').getContext('2d')
  function installed(name: string) {
    if (!ctx) return false
    const width = (fallback: string) => {
      ctx.font = '600 32px ' + JSON.stringify(name) + ', ' + fallback
      return ctx.measureText('MWil01@').width
    }
    // Missing faces use two different fallback fonts.
    return width('serif') === width('sans-serif')
  }
  function monospace(name: string) {
    if (!ctx) return false
    ctx.font = '600 32px ' + JSON.stringify(name) + ', sans-serif'
    const widths = ['W', 'i', '0', '@', ' '].map((char) => ctx.measureText(char).width)
    return widths[0] > 0 && Math.max(...widths) - Math.min(...widths) < 0.1
  }
  return { installed, monospace }
}
