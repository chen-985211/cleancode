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
  statusLabels?: { model: string; directory: string }
) {
  const buffer = terminal.buffer.active
  const rows = terminalRows(terminal)
  const status = statusLabels
    ? locateStatusLine(terminal, rows, statusLabels.model, statusLabels.directory)
    : undefined
  const y = rows.findLastIndex((line) => line.includes(marker))
  if (y < 0) throw new Error('Missing terminal marker ' + marker)
  const x = rows[y]!.indexOf(marker)
  const bg = buffer.getLine(buffer.viewportY + y)!.getCell(x)!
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
    async ({ data, columns, height, x, y, blankX, blankY, status }) => {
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
        return (
          '#' +
          [bytes[i]!, bytes[i + 1]!, bytes[i + 2]!]
            .map((c) => c.toString(16).padStart(2, '0'))
            .join('')
        )
      }
      const cell = (col: number, row: number) => pixel((col + 0.5) * cw, (row + 0.5) * ch)
      const ground = cell(blankX, blankY)
      if (!status) {
        // RGB-old and RGB-new both precede the four equal-width swatches with eight cells.
        return {
          ground,
          foreground: cell(x + 9, y),
          background: cell(x + 14, y),
          lightCollision: cell(x + 19, y),
          darkCollision: cell(x + 24, y)
        }
      }
      function dominantColor(col: number, row: number, length: number, exclude?: string) {
        const frequency = new Map<string, number>()
        for (let py = Math.ceil(row * ch); py < Math.floor((row + 1) * ch); py++) {
          for (let px = Math.ceil(col * cw); px < Math.floor((col + length) * cw); px++) {
            const c = pixel(px, py)
            if (c !== exclude) frequency.set(c, (frequency.get(c) ?? 0) + 1)
          }
        }
        return [...frequency].sort((a, b) => b[1] - a[1])[0]?.[0]
      }
      return {
        ground,
        composer: dominantColor(x, y, 8),
        model: dominantColor(status.model.column, status.row, status.model.length, ground),
        directory: dominantColor(
          status.directory.column,
          status.row,
          status.directory.length,
          ground
        )
      }
    },
    {
      data: png.toString('base64'),
      columns: terminal.cols,
      height: terminal.rows,
      x,
      y,
      blankX,
      blankY,
      status
    }
  )
  return {
    png,
    colors,
    sourceStatus: status,
    sourceBackground: bg.isBgRGB() ? '#' + bg.getBgColor().toString(16).padStart(6, '0') : null
  }
}
