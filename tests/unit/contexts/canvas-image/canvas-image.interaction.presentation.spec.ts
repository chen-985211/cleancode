import {
  imagePasteFiles,
  imageCropFromDrag,
  pastedImageScale
} from '../../../../src/contexts/canvas-image/presentation/canvasImageInteraction'
import {
  maximumCanvasZoom,
  minimumCanvasZoom
} from '../../../../src/contexts/block-graph/application/dto/BlockGraphSnapshot'

it.each([
  'textarea',
  'input',
  '[contenteditable=true]',
  '.xterm',
  '.todo-row',
  '.react-flow__node',
  '.app-shell__toolbar'
])('leaves paste inside %s with its owner', (selector) => {
  const surface = document.createElement('div')
  const child = document.createElement(
    selector === 'input' || selector === 'textarea' ? selector : 'div'
  )
  if (selector.startsWith('.')) child.className = selector.slice(1)
  if (selector.startsWith('[')) child.contentEditable = 'true'
  surface.append(child)
  const image = new File(['png'], 'a.png', { type: 'image/png' })
  expect(imagePasteFiles(child, surface, [image])).toEqual([])
  expect(imagePasteFiles(surface, surface, [image])).toEqual([image])
  expect(
    imagePasteFiles(surface, surface, [new File(['text'], 'a.txt', { type: 'text/plain' })])
  ).toEqual([])
})
it('normalizes reversed crop gestures in original pixels and ignores zero area', () => {
  expect(imageCropFromDrag({ x: 9.2, y: 7 }, { x: 1.1, y: 2 })).toEqual({
    x: 1,
    y: 2,
    width: 8,
    height: 5
  })
  expect(imageCropFromDrag({ x: 5, y: 3 }, { x: 5, y: 6 })).toBeNull()
})
it.each([minimumCanvasZoom, 1, maximumCanvasZoom])(
  'fits the pasted image within the visible canvas at zoom %s',
  (zoom) => {
    const rect = { x: 100, y: 50, width: 230, height: 150 }
    const size = { width: 2000, height: 500 }
    const scale = pastedImageScale(size, rect, zoom)
    expect(scale).toBeGreaterThan(0)
    expect(size.width * scale * zoom).toBeLessThanOrEqual(rect.width)
    expect(size.height * scale * zoom).toBeLessThanOrEqual(rect.height)
  }
)
