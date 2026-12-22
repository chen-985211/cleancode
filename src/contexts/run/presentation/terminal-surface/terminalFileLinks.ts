import type {
  IBufferRange,
  IBufferLine,
  ILink,
  ILinkProvider,
  Terminal as XTerm
} from '@xterm/xterm'
import { terminalPreviewFormat } from '../../application/services/terminalPreviewFormat'

export interface TerminalFileLinkCandidate {
  readonly startIndex: number
  readonly text: string
}

export interface TerminalImageLink {
  readonly target: string
  readonly range: IBufferRange
  readonly explicit: boolean
}

// Consume quoted paths and Markdown destinations as units, including spaces.
const localPathPattern =
  /\]\(((?:[^()\r\n]|\([^()\r\n]*\))+)\)|(?:^|[\s(（：])(?:"([^"]+)"|'([^']+)'|`([^`]+)`|(?![(（])([^\s"'`<>：\]]+))/gu

function isBareFile(text: string, explicit: boolean) {
  const format = terminalPreviewFormat(text)
  if (!format) return false
  if (explicit) return true
  if (!/^[\p{L}\p{N}_.@+-]+(?::\d+){0,2}$/u.test(text)) return false
  // Avoid treating ordinary mentions of config files in prose as links.
  return (
    format.kind === 'image' ||
    text.includes(':') ||
    !['json', 'yaml', 'ini'].includes(format.language)
  )
}

export function findTerminalFileLinkCandidates(line: string): TerminalFileLinkCandidate[] {
  const candidates: TerminalFileLinkCandidate[] = []
  for (const match of line.matchAll(localPathPattern)) {
    const raw = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? ''
    const text = trimTrailingPunctuation(raw)
    if (!text || text.includes('://') || text.length > 4096 || /^[\\/]{2}/u.test(text)) continue
    if (text.startsWith('![') || text.startsWith('[')) continue
    if (
      !/^(?:\.{1,2}[\\/]|\/|[a-z]:[\\/]|[\p{L}\p{N}_.@+-]+[\\/])/iu.test(text) &&
      !isBareFile(text, match[5] === undefined || raw === line.trim())
    )
      continue
    candidates.push({ startIndex: match.index + match[0].indexOf(raw), text })
  }
  return candidates
}

export function readTerminalLogicalLine(terminal: XTerm, row: number) {
  const buffer = terminal.buffer.active
  let first = row
  while (first > 0 && buffer.getLine(first)?.isWrapped && row - first < 64) first--
  let last = first
  let lastNonEmpty = -1
  let text = ''
  const spans: { row: number; line: IBufferLine; start: number }[] = []
  while (true) {
    const line = buffer.getLine(last)
    if (!line) break
    spans.push({ row: last, line, start: text.length })
    const continued = buffer.getLine(last + 1)?.isWrapped
    const part = line.translateToString(!continued)
    if (part.trim()) lastNonEmpty = last
    text += part
    if (!continued || text.length > 8192 || last - first >= 64) break
    last++
  }
  function cell(index: number) {
    const span = spans.findLast((value) => value.start <= index)
    if (!span) return null
    const x = mapStringIndexToCell(span.line, index - span.start)
    return x === null ? null : { x, y: span.row + 1 }
  }
  return { last, lastNonEmpty, text, cell }
}

export function overlaps(a: IBufferRange, b: IBufferRange) {
  const before = (p: IBufferRange['start'], q: IBufferRange['end']) =>
    p.y < q.y || (p.y === q.y && p.x < q.x)
  return !before(a.end, b.start) && !before(b.end, a.start)
}

export function createTerminalFileLinkProvider(
  terminal: XTerm,
  onActivate: (target: string) => void,
  onHover?: (target: string, event: MouseEvent, range: IBufferRange) => void,
  onLeave?: () => void,
  getImages?: () => readonly TerminalImageLink[] | undefined
): ILinkProvider {
  return {
    provideLinks: (bufferLineNumber, callback) => {
      const line = readTerminalLogicalLine(terminal, bufferLineNumber - 1)
      const images = getImages?.()
      const onRow = (range: IBufferRange) =>
        range.start.y <= bufferLineNumber && range.end.y >= bufferLineNumber
      const targets = images?.filter((image) => onRow(image.range)) ?? []
      for (const candidate of findTerminalFileLinkCandidates(line.text)) {
        if (images && terminalPreviewFormat(candidate.text)?.kind === 'image') continue
        const start = line.cell(candidate.startIndex)
        const end = line.cell(candidate.startIndex + candidate.text.length - 1)
        if (!start || !end) continue
        const range = { start, end }
        if (onRow(range) && !targets.some((link) => overlaps(link.range, range)))
          targets.push({ target: candidate.text, range, explicit: false })
      }
      const links: ILink[] = targets.map(({ target, range }) => ({
        activate: (event) => {
          if (hasOpenModifier(event)) onActivate(target)
        },
        hover: (event) => onHover?.(target, event, range),
        leave: () => onLeave?.(),
        decorations: { pointerCursor: true, underline: true },
        range,
        text: target
      }))
      callback(links.length > 0 ? links : undefined)
    }
  }
}
export function hasOpenModifier(event: Pick<MouseEvent, 'ctrlKey' | 'metaKey'>): boolean {
  return event.metaKey || event.ctrlKey
}

function trimTrailingPunctuation(value: string): string {
  return value.replace(/[),.;，。；、）】\]]+$/u, '')
}

function mapStringIndexToCell(line: IBufferLine, targetIndex: number): number | null {
  let stringIndex = 0
  for (let cellIndex = 0; cellIndex < line.length; cellIndex += 1) {
    const cell = line.getCell(cellIndex)
    if (!cell || cell.getWidth() === 0) continue
    const cellTextLength = cell.getChars().length || 1
    if (targetIndex < stringIndex + cellTextLength) return cellIndex + 1
    stringIndex += cellTextLength
  }
  return null
}
