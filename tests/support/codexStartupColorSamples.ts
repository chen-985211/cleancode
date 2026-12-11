import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { IBufferLine, Terminal } from '@xterm/headless'

export const codexTextRoles = [
  'model',
  'directory',
  'secondary',
  'keyHint',
  'warning',
  'accent',
  'tip'
] as const
type Role = (typeof codexTextRoles)[number]
export type CodexStartupFields = Record<Role, ReturnType<typeof readText>>

export function codexPalettePath(platform: NodeJS.Platform) {
  return resolve(
    'src/contexts/agent/infrastructure/providers/codex/palettes',
    `codex-${platform}.json`
  )
}

export function readNativeCodexPalette(platform: NodeJS.Platform) {
  return JSON.parse(readFileSync(codexPalettePath(platform), 'utf8')) as {
    platform: string
    version: string
    foregrounds: Record<Role, { dark: string; light: string }>
  }
}

// ConPTY and Unix PTYs can render wide characters before the warning. String
// offsets from translateToString are not necessarily terminal cell columns.
function readText(line: IBufferLine, row: number, text: string, offset: number) {
  let stringOffset = 0
  for (let column = 0; column < line.length; column++) {
    const cell = line.getCell(column)!
    if (!cell.getWidth()) continue
    if (stringOffset === offset) {
      if (!cell.isFgRGB() || !cell.isBgDefault() || cell.isDim() || cell.isInverse())
        throw new Error(
          `Expected literal foreground on the default background for "${text}" on row ${row}`
        )
      const rgb = cell.getFgColor()
      for (let i = 0; i < text.length; i++) {
        const next = line.getCell(column + i)
        if (
          !next ||
          next.getChars().toLowerCase() !== text[i]!.toLowerCase() ||
          !next.isFgRGB() ||
          next.getFgColor() !== rgb ||
          !next.isBgDefault() ||
          next.isDim() ||
          next.isInverse()
        )
          throw new Error(`Inconsistent Codex cells for "${text}" on row ${row}`)
      }
      return {
        row,
        column,
        length: text.length,
        foreground: '#' + rgb.toString(16).padStart(6, '0')
      }
    }
    stringOffset += (cell.getChars() || ' ').length
  }
  throw new Error(`Missing Codex cells for "${text}" on row ${row}`)
}

export function locateCodexStartupFields(
  terminal: Terminal,
  rows: string[],
  labels: { model: string; directory: string }
): CodexStartupFields {
  function field(row: number, text: string, last = false) {
    const content = rows[row]?.toLowerCase()
    const offset = (last ? content?.lastIndexOf(text) : content?.indexOf(text)) ?? -1
    if (offset < 0) throw new Error('Missing Codex startup field ' + text)
    return readText(
      terminal.buffer.active.getLine(terminal.buffer.active.viewportY + row)!,
      row,
      text,
      offset
    )
  }
  const status = rows.findLastIndex(
    (line) => line.toLowerCase().includes(labels.model) && line.endsWith(labels.directory)
  )
  const notice = rows.findLastIndex((line) => /\d+ warnings?\s*·\s*f2 to view/i.test(line))
  return {
    model: field(status, labels.model),
    directory: field(status, labels.directory, true),
    secondary: field(notice, 'view', true),
    keyHint: field(notice, 'f2', true),
    warning: field(notice, 'warning', true),
    accent: field(
      rows.findIndex((line) => line.includes('OpenAI Codex')),
      '>_'
    ),
    tip: field(
      rows.findIndex((line) => line.trimStart().startsWith('Tip:')),
      'tip:'
    )
  }
}

export function capturedCodexPalette(
  platform: NodeJS.Platform,
  version: string,
  dark: CodexStartupFields,
  light: CodexStartupFields
) {
  // Each direction must map one input operand to one output. An upstream
  // ambiguity needs a new selector or rendering contract; never silently guess.
  const forward = new Map<string, string>()
  const reverse = new Map<string, string>()
  const foregrounds = Object.fromEntries(
    codexTextRoles.map((role) => {
      const darkInk = dark[role].foreground
      const lightInk = light[role].foreground
      if (
        (forward.has(darkInk) && forward.get(darkInk) !== lightInk) ||
        (reverse.has(lightInk) && reverse.get(lightInk) !== darkInk)
      )
        throw new Error(`Ambiguous native Codex foreground for ${role}: ${darkInk} / ${lightInk}`)
      forward.set(darkInk, lightInk)
      reverse.set(lightInk, darkInk)
      return [role, { dark: darkInk, light: lightInk }]
    })
  )
  return { platform, version, foregrounds }
}
