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

it('routes page-level image pastes by keyboard focus, including an unfocused active canvas', () => {
  const host = document.createElement('div')
  host.innerHTML = `
    <button class="sidebar"></button>
    <div class="canvas-surface" tabindex="-1">
      <div class="react-flow">
        <div class="layout"><span></span></div>
        <div class="react-flow__panel"><span></span></div>
        <div class="react-flow__node"><span></span></div>
        <button class="canvas-action"></button>
      </div>
      <div class="canvas-image-node" data-editing="pen">
        <button class="canvas-image-object"></button>
        <div class="canvas-image-tools"><button></button></div>
      </div>
      <div class="xterm"><textarea></textarea></div>
    </div>`
  document.body.append(host)
  onTestFinished(() => host.remove())
  const surface = host.querySelector<HTMLElement>('.canvas-surface')!
  const image = new File(['image'], 'sample.png', { type: 'image/png' })
  const text = new File(['text'], 'note.txt', { type: 'text/plain' })
  surface.focus()
  expect(imagePasteFiles(host.querySelector('.layout span'), surface, [image])).toEqual([image])
  for (const selector of ['.react-flow__panel span', '.react-flow__node span', '.canvas-action']) {
    expect(imagePasteFiles(host.querySelector(selector), surface, [image])).toEqual([])
  }
  for (const [selector, accepted] of [
    ['.canvas-surface', true],
    ['.canvas-image-object', true],
    ['.canvas-image-tools button', true],
    ['textarea', false],
    ['.sidebar', false]
  ] as const) {
    host.querySelector<HTMLElement>(selector)!.focus()
    for (const root of [document, document.documentElement, document.body]) {
      expect(imagePasteFiles(root, surface, [text, image])).toEqual(accepted ? [image] : [])
    }
  }
  expect(imagePasteFiles(surface, surface, [image])).toEqual([])
  host.querySelector<HTMLElement>('.sidebar')!.blur()
  expect(imagePasteFiles(document.body, surface, [image])).toEqual([image])
  for (const attribute of ['inert', 'hidden', 'aria-hidden']) {
    host.setAttribute(attribute, 'true')
    expect(imagePasteFiles(document.body, surface, [image])).toEqual([])
    host.removeAttribute(attribute)
  }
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
