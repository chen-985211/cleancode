import type { IBufferCell, IBufferRange, Terminal } from '@xterm/xterm'
import { terminalPreviewFormat } from '../../application/services/terminalPreviewFormat'
import {
  findTerminalFileLinkCandidates,
  readTerminalLogicalLine,
  overlaps,
  type TerminalImageLink
} from './terminalFileLinks'

export function localImageTarget(uri: string) {
  if (!uri || uri.length > 4096 || /\p{Cc}/u.test(uri)) return null
  let target = uri
  if (/^file:\//iu.test(uri)) {
    try {
      const url = new URL(uri)
      if (url.hostname || /%2f|%5c/iu.test(url.pathname)) return null
      target = decodeURIComponent(url.pathname).replace(/^\/(?=[a-z]:\/)/iu, '')
    } catch {
      return null
    }
  } else if (/^[a-z][a-z\d+.-]*:/iu.test(uri) && !/^[a-z]:[\\/]/iu.test(uri)) {
    return null
  }
  if (/^[\\/]{2}|\p{Cc}/u.test(target)) return null
  return terminalPreviewFormat(target)?.kind === 'image' ? target : null
}

// xterm 6's public OSC handler only receives hover/activation events. Read its
// existing cell IDs for inline rendering instead of replaying the PTY stream.
type OscTerminal = Terminal & {
  _core?: {
    _oscLinkService?: {
      getLinkData(id: number): { uri: string } | undefined
      _dataByLinkId?: ReadonlyMap<number, unknown>
    }
  }
}
type OscCell = IBufferCell & { hasExtendedAttrs?(): boolean; extended?: { urlId: number } }
type OscSpan = { id: number; range: IBufferRange; target: string | null }

function readOscSpans(terminal: Terminal, start: number, end: number) {
  const spans: OscSpan[] = []
  const service = (terminal as OscTerminal)._core?._oscLinkService
  if (!service?.getLinkData || service._dataByLinkId?.size === 0) return spans
  const buffer = terminal.buffer.active
  const cell = buffer.getNullCell() as OscCell
  for (let row = start; row < end; row++) {
    const line = buffer.getLine(row)
    if (!line) continue
    for (let x = 0; x < line.length; x++) {
      line.getCell(x, cell)
      const id = cell.hasExtendedAttrs?.() && cell.extended?.urlId
      if (!id) continue
      const prev = spans.at(-1)
      const pos = { x: x + 1, y: row + 1 }
      if (
        prev?.id === id &&
        ((prev.range.end.y === row + 1 && prev.range.end.x === x) ||
          (prev.range.end.y === row && x === 0 && line.isWrapped))
      ) {
        prev.range.end = pos
        continue
      }
      const target = localImageTarget(service.getLinkData(id)?.uri ?? '')
      // Keep rejected ranges too: a remote link's label must never trigger local I/O.
      spans.push({ id, range: { start: pos, end: pos }, target })
    }
  }
  // CLIs may close and reopen the same OSC link around a newline. Only merge
  // adjacent fragments that actually reconstruct a suffix of the destination.
  const merged: OscSpan[] = []
  for (const span of spans) {
    const prev = merged.at(-1)
    const { start, end } = span.range
    if (prev && prev.target && prev.target === span.target && prev.range.end.y + 1 === start.y) {
      const a = buffer.getLine(prev.range.end.y - 1)!
      const b = buffer.getLine(start.y - 1)!
      const left = a.translateToString(
        true,
        prev.range.start.y === prev.range.end.y ? prev.range.start.x - 1 : 0,
        prev.range.end.x
      )
      const right = b.translateToString(true, start.x - 1, end.x)
      if (
        !a.translateToString(true, prev.range.end.x).trim() &&
        !b.translateToString(true, 0, start.x - 1).trim() &&
        left &&
        right &&
        prev.target.endsWith(left + right)
      ) {
        prev.range.end = end
        continue
      }
    }
    merged.push(span)
  }
  return merged
}

type TextLine = Pick<ReturnType<typeof readTerminalLogicalLine>, 'text' | 'cell'>

const imageSuffix = /\.(?:png|jpe?g|webp|gif)\b/iu
const extensionTail = /^\s*([a-z]{1,4})(?=[\s)\]）"'`，。]|$)/iu

// Some TUIs print their own newline and indentation instead of using automatic wrapping.
// Only stitch fragments with path evidence, preserving both original cell maps.
function joinPath(previous: TextLine, next: TextLine): TextLine | undefined {
  const left = previous.text.trimEnd()
  const right = next.text.trimStart()
  const fragment = left.split(/[\s(（"'`]/u).at(-1)
  if (
    !fragment ||
    !right ||
    left.length + right.length > 8192 ||
    !/^[\p{L}\p{N}_.@+-]/u.test(right) ||
    /^\.{1,2}[\\/]/u.test(right)
  )
    return
  const tail = extensionTail.exec(right)?.[1]
  const partial =
    /[\p{L}\p{N}][-_]$/u.test(fragment) ||
    /[\\/]$/u.test(fragment) ||
    (tail && /\.[a-z]{0,3}$/iu.test(fragment) && imageSuffix.test(fragment + tail)) ||
    (/[\\/]/u.test(fragment) &&
      !terminalPreviewFormat(fragment) &&
      (right !== next.text || /[(（][^)）]*$/u.test(left)))
  if (!partial) return
  return {
    text: left + right,
    cell: (index) =>
      index < left.length
        ? previous.cell(index)
        : next.cell(index - left.length + next.text.length - right.length)
  }
}

export function readTerminalImages(terminal: Terminal) {
  const buffer = terminal.buffer.active
  const first = buffer.viewportY
  const end = first + terminal.rows
  const start = Math.max(0, first - 3)
  const osc = readOscSpans(terminal, start, end)
  const links: TerminalImageLink[] = []
  for (const { target, range } of osc) {
    if (target && range.end.y > first) links.push({ target, range, explicit: true })
  }
  let lastRow = Math.min(terminal.rows - 1, buffer.baseY + buffer.cursorY - first)
  const recent: TextLine[] = []
  for (let i = start; i < end;) {
    const line = readTerminalLogicalLine(terminal, i)
    lastRow = Math.max(lastRow, Math.min(line.lastNonEmpty, end - 1) - first)
    let current: TextLine = line
    if (imageSuffix.test(line.text) || extensionTail.test(line.text)) {
      for (let j = recent.length - 1; j >= 0; j--) {
        const combined = joinPath(recent[j]!, current)
        if (!combined) break
        current = combined
      }
    }
    recent.push(line)
    if (recent.length > 3) recent.shift()
    const firstRow = i
    i = Math.max(line.last + 1, i + 1)
    if (!imageSuffix.test(current.text)) continue
    for (const { text: target, startIndex } of findTerminalFileLinkCandidates(current.text)) {
      if (terminalPreviewFormat(target)?.kind !== 'image') continue
      const start = current.cell(startIndex)
      const finish = current.cell(startIndex + target.length - 1)
      if (!start || !finish || finish.y <= Math.max(firstRow, first) || finish.y > end) continue
      const range = { start, end: finish }
      if (!osc.some((span) => overlaps(span.range, range)))
        links.push({ target, range, explicit: false })
    }
  }
  links.sort((a, b) => a.range.end.y - b.range.end.y || a.range.end.x - b.range.end.x)
  // A short label can be corroborated by one unambiguous full path on screen.
  const paths = new Map<string, string | null>()
  for (const { target } of links) {
    const name = target.split(/[\\/]/u).at(-1)!
    if (target === name) continue
    paths.set(name, paths.has(name) && paths.get(name) !== target ? null : target)
  }
  const images = links.flatMap((link) => {
    if (link.explicit || !paths.has(link.target)) return [link]
    const path = paths.get(link.target)
    return path ? [{ ...link, target: path }] : []
  })
  return { images, lastRow }
}
