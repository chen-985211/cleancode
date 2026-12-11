import type { Page } from 'playwright'
import type { Terminal } from '@xterm/headless'

export function terminalRows(terminal: Terminal): string[] {
  const buffer = terminal.buffer.active
  return Array.from(
    { length: terminal.rows },
    (_, row) => buffer.getLine(buffer.viewportY + row)?.translateToString(true) ?? ''
  )
}

function locateStatusLine(terminal: Terminal, rows: string[], model: string, directory: string) {
  const row = rows.findLastIndex(
    (line) => line.toLowerCase().includes(model.toLowerCase()) && line.endsWith(directory)
  )
  if (row < 0) throw new Error('Missing Codex model and working directory on the status line')
  const buffer = terminal.buffer.active
  const line = buffer.getLine(buffer.viewportY + row)!
  const field = (column: number, length: number) => {
    const cell = line.getCell(column)!
    const color = (rgb: boolean, indexed: boolean, value: number) =>
      rgb ? '#' + value.toString(16).padStart(6, '0') : indexed ? value : 'default'
    return {
      column,
      length,
      foreground: color(cell.isFgRGB(), cell.isFgPalette(), cell.getFgColor()),
      background: color(cell.isBgRGB(), cell.isBgPalette(), cell.getBgColor()),
      inverse: Boolean(cell.isInverse()),
      dim: Boolean(cell.isDim())
    }
  }
  return {
    row,
    model: field(rows[row]!.toLowerCase().indexOf(model.toLowerCase()), model.length),
    directory: field(rows[row]!.lastIndexOf(directory), directory.length)
  }
}

export async function sampleNativeTerminalTheme(
  page: Page,
  terminal: Terminal,
  marker: string,
  labels?: { model: string; directory: string; submitted: string } | 'claude'
) {
  const buffer = terminal.buffer.active
  const rows = terminalRows(terminal)
  function locateText(text: string) {
    const row = rows.findLastIndex((line) => line.includes(text))
    if (row < 0) throw new Error('Missing terminal marker ' + text)
    const column = rows[row]!.indexOf(text)
    const cell = buffer.getLine(buffer.viewportY + row)!.getCell(column)!
    return {
      row,
      column,
      length: text.length,
      background: cell.isBgRGB() ? '#' + cell.getBgColor().toString(16).padStart(6, '0') : null
    }
  }
  const draft = locateText(marker)
  const claude =
    labels === 'claude'
      ? { title: locateText('Claude Code'), secondary: locateText('API Usage Billing') }
      : undefined
  const codex =
    labels && labels !== 'claude'
      ? {
          status: locateStatusLine(terminal, rows, labels.model, labels.directory),
          submitted: locateText(labels.submitted)
        }
      : undefined
  const blankX = terminal.cols - 5
  const blankY = rows.findIndex((line, row) => {
    const cell = buffer.getLine(buffer.viewportY + row)?.getCell(blankX)
    return (
      !line.trim() &&
      cell?.isBgDefault() &&
      !cell.isInverse() &&
      (blankX !== buffer.cursorX || row !== buffer.cursorY)
    )
  })
  if (blankY < 0) throw new Error('Missing an empty default-background cell')
  const png = await page
    .locator('[data-terminal-content-ready="true"] .xterm-screen')
    .screenshot({ scale: 'css' })
  const colors = await page.evaluate(
    async ({ data, columns, height, x, y, markerLength, blankX, blankY, codex, claude }) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const bytes = context.getImageData(0, 0, canvas.width, canvas.height).data
      const cw = canvas.width / columns
      const ch = canvas.height / height
      function pixel(x: number, y: number) {
        const i = 4 * (Math.floor(y) * canvas.width + Math.floor(x))
        return (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!
      }
      const hex = (rgb: number) => '#' + rgb.toString(16).padStart(6, '0')
      const cell = (col: number, row: number) => hex(pixel((col + 0.5) * cw, (row + 0.5) * ch))
      const backdrop = pixel((blankX + 0.5) * cw, (blankY + 0.5) * ch)
      const ground = hex(backdrop)
      if (!codex && !claude) {
        // RGB-old and RGB-new both precede the equal-width swatches with eight cells.
        return {
          ground,
          foreground: cell(x + 9, y),
          background: cell(x + 14, y),
          lightCollision: cell(x + 19, y),
          darkCollision: cell(x + 24, y),
          lightModel: cell(x + 29, y),
          lightDirectory: cell(x + 34, y),
          darkModel: cell(x + 39, y),
          darkDirectory: cell(x + 44, y)
        }
      }
      function colorCounts(col: number, row: number, length: number) {
        const frequency = new Map<number, number>()
        for (let py = Math.ceil(row * ch); py < Math.floor((row + 1) * ch); py++) {
          for (let px = Math.ceil(col * cw); px < Math.floor((col + length) * cw); px++) {
            const c = pixel(px, py)
            frequency.set(c, (frequency.get(c) ?? 0) + 1)
          }
        }
        return frequency
      }
      // Antialiased edges can outnumber solid strokes. Sample the pixel furthest
      // from the background, then validate it against that frame's raw CLI foreground.
      const inkOnGround = (row: number, field: { column: number; length: number }) => {
        let ink = backdrop
        let maxDistance = 0
        for (const rgb of colorCounts(field.column, row, field.length).keys()) {
          const red = (rgb >>> 16) - (backdrop >>> 16)
          const green = ((rgb >>> 8) & 255) - ((backdrop >>> 8) & 255)
          const blue = (rgb & 255) - (backdrop & 255)
          const distance = red * red + green * green + blue * blue
          if (distance > maxDistance) {
            maxDistance = distance
            ink = rgb
          }
        }
        return hex(ink)
      }
      if (claude)
        return {
          ground,
          title: inkOnGround(claude.title.row, claude.title),
          secondary: inkOnGround(claude.secondary.row, claude.secondary),
          draft: inkOnGround(y, { column: x, length: markerLength })
        }
      const { status, submitted } = codex!
      const background = (col: number, row: number, length: number) =>
        hex([...colorCounts(col, row, length)].sort((a, b) => b[1] - a[1])[0]![0])
      return {
        ground,
        composer: background(x, y, markerLength),
        submitted: background(submitted.column, submitted.row, submitted.length),
        model: inkOnGround(status.row, status.model),
        directory: inkOnGround(status.row, status.directory)
      }
    },
    {
      data: png.toString('base64'),
      columns: terminal.cols,
      height: terminal.rows,
      x: draft.column,
      y: draft.row,
      markerLength: draft.length,
      blankX,
      blankY,
      codex,
      claude
    }
  )
  return {
    png,
    colors,
    sourceStatus: codex?.status,
    sourceBackground: draft.background,
    sourceSubmittedBackground: codex?.submitted.background
  }
}
