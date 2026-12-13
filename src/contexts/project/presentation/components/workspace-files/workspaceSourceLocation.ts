export interface WorkspaceSourceLocation {
  readonly path: string
  readonly symbol?: string
  readonly line?: number
  readonly endLine?: number
}

// Treat identifiers as complete tokens. Other symbol names (e.g. operators) remain literal.
function symbolOffset(text: string, symbol: string, from = 0) {
  const identifier = /[\p{ID_Continue}$]/u
  for (let at = text.indexOf(symbol, from); at !== -1; at = text.indexOf(symbol, at + 1)) {
    if (at > 0 && identifier.test(symbol[0]!) && identifier.test(text[at - 1]!)) continue
    const after = text[at + symbol.length]
    if (after && identifier.test(symbol.at(-1)!) && identifier.test(after)) continue
    return at
  }
  return -1
}

// Offsets refer to the editor draft (normalized newlines), never a second read from disk.
export function locateWorkspaceSource(text: string, location: WorkspaceSourceLocation) {
  const { line, endLine = line, symbol } = location
  if (line !== undefined && endLine !== undefined) {
    const lines = text.split('\n')
    if (line < 1 || endLine < line || endLine > lines.length) return null
    const range = lines.slice(line - 1, endLine).join('\n')
    if (symbol && symbolOffset(range, symbol) < 0) return null
    const start = lines.slice(0, line - 1).reduce((sum, value) => sum + value.length + 1, 0)
    return { line, start, end: start + range.length }
  }
  if (!symbol) return { line: 1, start: 0, end: 0 }
  const start = symbolOffset(text, symbol)
  if (start < 0 || symbolOffset(text, symbol, start + 1) >= 0) return null
  return { line: text.slice(0, start).split('\n').length, start, end: start + symbol.length }
}
