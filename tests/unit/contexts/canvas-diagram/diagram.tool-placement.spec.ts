import { placeDiagramTools } from '../../../../src/contexts/canvas-diagram/presentation/diagramToolPlacement'

const area = { x: 40, y: 60, width: 1400, height: 900 }
const diagram = { x: 450, y: 410, width: 560, height: 440 }
const tools = { height: 320, toolbar: { width: 780, height: 44 } }
const place = (box: typeof diagram) => placeDiagramTools(area, box, box.x + 16, tools)

it('aligns the panel with the title above the entire diagram when several sides fit', () => {
  const panel = place(diagram)
  expect(panel.compact).toBe(false)
  expect(panel.left).toBe(466)
  expect(panel.top + tools.height).toBeLessThan(diagram.y)
})

it('prefers a free side over the bottom and clamps to the safe canvas', () => {
  const left = place({ ...diagram, y: 120 })
  expect(left.left + left.width).toBeLessThan(diagram.x)
  expect(left.top).toBe(120)
  const right = place({ ...diagram, x: -100, y: 800, height: 1200 })
  expect(right.left).toBeGreaterThanOrEqual(area.x)
  expect(right.top + tools.height).toBeLessThanOrEqual(area.y + area.height)
  const beside = place({ ...diagram, x: -100, y: -60 })
  expect(beside.left).toBeGreaterThan(460)
  expect(beside.top).toBe(area.y)
})

it('uses the free area below a wide diagram before switching to a toolbar', () => {
  const panel = place({ ...diagram, x: 100, y: 70, width: 1300 })
  expect(panel.compact).toBe(false)
  expect(panel.top).toBeGreaterThan(510)
})

it('keeps a compact toolbar outside the diagram and bounds long review results', () => {
  const wide = { x: 120, y: 160, width: 1280, height: 620 }
  const bar = place(wide)
  expect(bar.compact).toBe(true)
  expect(bar.top + tools.toolbar.height).toBeLessThan(wide.y)
  const review = placeDiagramTools(area, wide, 1300, {
    height: 530,
    toolbar: { width: 900, height: 210 }
  })
  expect(review.left + 900).toBeLessThanOrEqual(area.x + area.width)
  expect(review.top).toBeGreaterThan(wide.y + wide.height)
  expect(review.top + review.maxHeight).toBeLessThanOrEqual(area.y + area.height)
})

it('leaves an operable strip inside a narrow, fully occupied viewport', () => {
  const safe = { x: 70, y: 120, width: 280, height: 380 }
  const bar = placeDiagramTools(safe, { x: -80, y: 0, width: 960, height: 600 }, -80, tools)
  expect(bar.compact).toBe(true)
  expect(bar.left).toBe(safe.x)
  expect(bar.width).toBe(safe.width)
  expect(bar.maxHeight).toBeGreaterThanOrEqual(40)
  expect(bar.maxHeight).toBeLessThan(90)
  expect(bar.top + bar.maxHeight).toBeLessThanOrEqual(safe.y + safe.height)
})

it('keeps a tall diagram clear by fitting a narrower panel beside it', () => {
  const tall = { x: 330, y: 44, width: 1000, height: 990 }
  const panel = place(tall)
  expect(panel.left).toBeGreaterThanOrEqual(area.x)
  expect(panel.width).toBeGreaterThanOrEqual(240)
  expect(panel.left + panel.width).toBeLessThan(tall.x)
})

it('keeps the upper strip on equal margins when a review makes the toolbar scroll', () => {
  const box = { x: 90, y: 180, width: 1300, height: 660 }
  const results = { height: 450, toolbar: { width: 840, height: 205 } }
  for (const y of [180, 179.99]) {
    const panel = placeDiagramTools(area, { ...box, y }, 110, results)
    expect(panel.top + panel.maxHeight).toBeLessThan(y)
  }
})

it('trades the gap for a whole row before allowing the toolbar to scroll', () => {
  const box = { x: 90, y: 138, width: 1300, height: 800 }
  const wrapped = { height: 340, toolbar: { width: 1400, height: 76 } }
  const rows = placeDiagramTools(area, box, 90, wrapped)
  expect(rows.maxHeight).toBeGreaterThanOrEqual(76)
  expect(rows.top + 76).toBeLessThanOrEqual(box.y)
  const single = placeDiagramTools(area, { ...box, y: 120 }, 90, wrapped)
  expect(single.maxHeight).toBe(44)
})
