interface Size {
  width: number
  height: number
}
interface Rect extends Size {
  x: number
  y: number
}

const gap = 12
// Compact controls have a 30px target with 2px between rows and 7px around them.
const toolbarRow = 44
const rowStep = 32

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max))
}

// All measurements are in screen pixels, including the space outside the zoomed drawing.
export function placeDiagramTools(
  area: Rect,
  diagram: Rect,
  titleLeft: number,
  { height, toolbar }: { height: number; toolbar: Size }
) {
  const right = area.x + area.width
  const bottom = area.y + area.height
  const above = Math.min(area.height, diagram.y - gap - area.y)
  const below = Math.min(area.height, bottom - diagram.y - diagram.height - gap)
  const before = Math.min(area.width, diagram.x - gap - area.x)
  const after = Math.min(area.width, right - diagram.x - diagram.width - gap)
  // If even one row would cover a tall drawing, wrap the controls in a
  // narrower side panel while there is room for the style selectors.
  const side = Math.max(before, after)
  const panelWidth = Math.min(area.width, 360)
  const width =
    Math.max(above, below) < toolbarRow && side >= 240 ? Math.min(side, panelWidth) : panelWidth
  const left = clamp(titleLeft, area.x, right - width)
  const panel = { compact: false, width, left, maxHeight: area.height }
  if (above >= height) return { ...panel, top: area.y + above - height, maxHeight: above }

  const top = clamp(diagram.y, area.y, bottom - height)
  if (before >= width) return { ...panel, left: area.x + before - width, top }
  if (after >= width) return { ...panel, left: right - after, top }
  if (below >= height) return { ...panel, top: bottom - below, maxHeight: below }

  // Keep the whole toolbar in a clear strip when possible.
  // On a filled canvas only one row covers the edge.
  const useTop =
    above + gap >= toolbar.height ||
    (below + gap < toolbar.height && above + gap > 0 && Math.round(above) >= Math.round(below))
  // Give up the gap before clipping controls. If content still overflows,
  // expose whole rows so every visible action has its full hit target.
  const room = Math.min(area.height, (useTop ? above : below) + gap)
  const rows = Math.max(0, Math.floor((room - toolbarRow) / rowStep))
  const maxHeight = Math.min(
    area.height,
    toolbar.height <= room ? room : toolbarRow + rows * rowStep
  )
  const barHeight = Math.min(toolbar.height, maxHeight)
  const barWidth = Math.min(area.width, toolbar.width)
  return {
    compact: true,
    left: clamp(titleLeft, area.x, right - barWidth),
    top: useTop ? area.y + Math.max(0, above - barHeight) : bottom - Math.max(below, barHeight),
    width: barWidth,
    maxHeight
  }
}

// Clip the four strips around an obstacle to the current safe rectangle.
function outside(area: Rect, obstacle: Rect): Rect[] {
  const right = area.x + area.width
  const bottom = area.y + area.height
  const x = clamp(obstacle.x + obstacle.width + gap, area.x, right)
  const y = clamp(obstacle.y + obstacle.height + gap, area.y, bottom)
  return [
    { ...area, x, width: right - x },
    { ...area, width: clamp(obstacle.x - gap - area.x, 0, area.width) },
    { ...area, y, height: bottom - y },
    { ...area, height: clamp(obstacle.y - gap - area.y, 0, area.height) }
  ]
}

export function placeDiagramReport(area: Rect, diagram: Rect, bar: Rect) {
  // A usable strip clear of both surfaces wins. When the drawing fills the
  // viewport, stay alongside the controls and let the list scroll internally.
  const fits = (space: Rect) => space.width >= Math.min(280, area.width) && space.height >= 260
  const shallow = (space: Rect) => space.width >= 560 && space.height >= 166
  const adjacent = outside(area, bar)
  const clear = adjacent.flatMap((space) => outside(space, diagram))
  const capacity = (space: Rect) => Math.min(space.width, 388) * Math.min(space.height, 416)
  const largest = (spaces: Rect[]) => spaces.sort((a, b) => capacity(b) - capacity(a))[0]
  const space =
    largest(clear.filter(fits)) ??
    largest(clear.filter(shallow)) ??
    largest(adjacent.filter(fits)) ??
    largest(adjacent.filter((s) => s.width >= Math.min(260, area.width) && s.height >= 100)) ??
    area
  const wide = !fits(space) && shallow(space)
  const width = Math.min(space.width, wide ? 608 : 388)
  const maxHeight = Math.min(space.height, 416)
  const left = clamp(bar.x + bar.width - width, space.x, space.x + space.width - width)
  const top = clamp(bar.y, space.y, space.y + space.height - maxHeight)
  return { left, top, width, maxHeight, wide, alignBottom: top + maxHeight <= bar.y }
}
