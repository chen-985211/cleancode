import type { Page } from 'playwright'
import type { Terminal } from '@xterm/headless'
import { codexTextRoles, locateCodexStartupFields } from './codexStartupColorSamples'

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

interface NativeFrameColors {
  ground: string
  foreground?: string
  background?: string
  lightCollision?: string
  darkCollision?: string
  sampledForegrounds?: string[]
  model?: string
  directory?: string
  composer?: string
  submitted?: string
  foregrounds?: Record<string, string>
}

export async function sampleNativeTerminalTheme(
  page: Page,
  terminal: Terminal,
  marker: string,
  statusLabels?: { model: string; directory: string },
  phase?: 'startup' | { submitted: string }
) {
  const buffer = terminal.buffer.active
  const rows = terminalRows(terminal)
  const status = statusLabels
    ? locateStatusLine(terminal, rows, statusLabels.model, statusLabels.directory)
    : undefined
  const fields =
    phase === 'startup' && statusLabels
      ? locateCodexStartupFields(terminal, rows, statusLabels)
      : undefined
  const submittedText = typeof phase === 'object' ? phase.submitted : undefined
  const submittedRow = submittedText
    ? rows.findLastIndex((line) => line.includes(submittedText))
    : -1
  if (submittedText && submittedRow < 0) throw new Error('Missing submitted Codex message')
  const submitted = submittedText
    ? {
        row: submittedRow,
        column: rows[submittedRow]!.indexOf(submittedText),
        length: submittedText.length
      }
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
  const colors: NativeFrameColors = await page.evaluate(
    async ({
      data,
      columns,
      height,
      x,
      y,
      blankX,
      blankY,
      status,
      fields,
      submitted,
      swatchCount
    }) => {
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
      if (!status) {
        // RGB-old and RGB-new both precede the equal-width swatches with eight cells.
        return {
          ground,
          foreground: cell(x + 9, y),
          background: cell(x + 14, y),
          lightCollision: cell(x + 19, y),
          darkCollision: cell(x + 24, y),
          sampledForegrounds: Array.from({ length: swatchCount }, (_, i) => cell(x + 29 + 5 * i, y))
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
      // from the background, then validate it against the real CLI on direct startup.
      const inkOnGround = (field: { column: number; length: number }, row: number) => {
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
      const composer = [...colorCounts(x, y, 8)].sort((a, b) => b[1] - a[1])[0]![0]
      return {
        ground,
        composer: hex(composer),
        model: inkOnGround(status.model, status.row),
        directory: inkOnGround(status.directory, status.row),
        ...(fields && {
          foregrounds: Object.fromEntries(
            Object.entries(fields).map(([role, field]) => [role, inkOnGround(field, field.row)])
          )
        }),
        ...(submitted && {
          submitted: hex(
            [...colorCounts(submitted.column, submitted.row, submitted.length)].sort(
              (a, b) => b[1] - a[1]
            )[0]![0]
          )
        })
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
      status,
      fields,
      submitted,
      swatchCount: 2 * codexTextRoles.length
    }
  )
  return {
    png,
    colors,
    sourceStatus: status,
    fields,
    sourceBackground: bg.isBgRGB() ? '#' + bg.getBgColor().toString(16).padStart(6, '0') : null
  }
}
