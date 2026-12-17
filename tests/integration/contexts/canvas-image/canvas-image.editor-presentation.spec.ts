// @vitest-environment node
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { Locator } from 'playwright'
import type {} from '../../../fixtures/presentation/canvasImageEditor'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
import { setElectronContentSize } from '../../../support/e2eWindow'

const directory = 'test-results/canvas-image'
const host = useElectronComponentWindow(undefined, {
  directory,
  scope:
    'Electron light and dark themes, 100% and 152% canvas zoom. Covers toolbar opening, closing and reversal at either motion preference, crop exit placement, hover dwell, icon motion, selection, history, interrupted strokes, delayed save refresh, retry and keyboard focus.'
})
beforeAll(() => assertElectronRunsInBackground(host.application))

function readToolbarFrame(toolbar: HTMLElement) {
  const rect = toolbar.getBoundingClientRect()
  return {
    x: rect.x,
    y: rect.y,
    buttonWidth: toolbar.querySelector('button')!.getBoundingClientRect().width,
    opacity: Number(getComputedStyle(toolbar).opacity),
    inert: toolbar.inert,
    hit: !!document
      .elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      ?.closest('.canvas-image-tools-anchor')
  }
}

async function bitmapDigest(canvas: Locator) {
  return createHash('sha256')
    .update(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL()))
    .digest('hex')
}

describe('image editing hint', () => {
  beforeAll(async () => {
    // The first navigation also compiles the fixture in the suite's fresh Vite cache.
    await host.page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html')
    await host.page.getByRole('button', { name: 'Edit canvas image' }).locator('canvas').waitFor()
  }, 30_000)

  // The first Electron screenshot and both tooltip transitions share the test budget on macOS.
  const hintTimeout = 5_000
  it('shows the editing hint after hovering and opens on double-click while Enter stays idle', async () => {
    const { page } = host
    const picture = page.getByRole('button', { name: 'Edit canvas image' })
    const hint = page.getByRole('tooltip', { name: 'Double-click to edit' })
    await picture.press('Enter')
    expect(await picture.getAttribute('aria-expanded')).toBe('false')
    await page.mouse.move(1, 1)
    expect(await hint.count()).toBe(0)
    await picture.hover()
    await hint.waitFor({ state: 'visible', timeout: hintTimeout })
    expect(await picture.getAttribute('data-state')).toBe('delayed-open')
    await page.screenshot({ path: join(directory, 'image-edit-hint.png') })
    await picture.dblclick()
    expect(await picture.getAttribute('aria-expanded')).toBe('true')
    await hint.waitFor({ state: 'hidden', timeout: hintTimeout })
  }, 10_000)
})

it('uses a translucent delete button unless the user requests reduced transparency or more contrast', async () => {
  const { page } = host
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html')
  const remove = page.getByRole('button', { name: 'Delete canvas image' })
  await remove.waitFor()
  await page.mouse.move(1, 1)
  const session = await page.context().newCDPSession(page)
  try {
    for (const [transparency, contrast, opaque] of [
      ['no-preference', 'no-preference', false],
      ['reduce', 'no-preference', true],
      ['no-preference', 'more', true]
    ] as const) {
      await session.send('Emulation.setEmulatedMedia', {
        features: [
          { name: 'prefers-reduced-transparency', value: transparency },
          { name: 'prefers-contrast', value: contrast }
        ]
      })
      const alpha = await remove.evaluate((button) => {
        const ctx = document.createElement('canvas').getContext('2d')!
        ctx.fillStyle = getComputedStyle(button).backgroundColor
        ctx.fillRect(0, 0, 1, 1)
        return ctx.getImageData(0, 0, 1, 1).data[3]! / 255
      })
      expect(alpha).toBeGreaterThan(0)
      expect(alpha === 1, `${transparency} / ${contrast}`).toBe(opaque)
    }
  } finally {
    await session.detach()
  }
})

it('retains a saveable draft at the sample limit and lets Undo free capacity', async () => {
  const { page } = host
  await page.goto(
    host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html?near-capacity&defer-refresh'
  )
  const picture = page.getByRole('button', { name: 'Edit canvas image' })
  const canvas = picture.locator('canvas')
  await canvas.waitFor()
  await picture.dblclick()
  const group = page.getByRole('group', { name: 'Image tools' })
  await group.getByRole('button', { name: 'Rectangle' }).click()
  const box = (await canvas.boundingBox())!
  const drag = async () => {
    await page.mouse.move(box.x + 12, box.y + 12)
    await page.mouse.down()
    await page.mouse.move(box.x + 90, box.y + 110, { steps: 6 })
    await page.mouse.up()
  }
  await drag()
  expect(await group.getByRole('button', { name: 'Undo' }).isDisabled()).toBe(true)
  await group.getByRole('button', { name: 'Pen' }).click()
  await drag()
  await group.getByRole('alert').waitFor()
  await page.screenshot({ path: join(directory, 'drawing-limit.png') })
  const undo = group.getByRole('button', { name: 'Undo' })
  await undo.click()
  await drag()
  await group.getByRole('button', { name: 'Save' }).click()
  expect(
    await page.evaluate(() =>
      window.canvasImageSaveAttempts[0]?.strokes.map((s) => s.points.length)
    )
  ).toEqual([199998, 2])
})

it('draws a hollow rectangle in either direction and undoes or redoes one whole gesture', async () => {
  const { page } = host
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html?defer-refresh')
  const picture = page.getByRole('button', { name: 'Edit canvas image' })
  const canvas = picture.locator('canvas')
  await canvas.waitFor()
  await picture.dblclick()
  const group = page.getByRole('group', { name: 'Image tools' })
  const undo = group.getByRole('button', { name: 'Undo' })
  const redo = group.getByRole('button', { name: 'Redo' })
  expect(await undo.count()).toBe(1)
  expect(await undo.isDisabled()).toBe(true)
  expect(await redo.isDisabled()).toBe(true)
  const box = (await canvas.boundingBox())!
  const drag = async (x: number, y: number, endX: number, endY: number) => {
    await page.mouse.move(box.x + x, box.y + y)
    await page.mouse.down()
    await page.mouse.move(box.x + endX, box.y + endY, { steps: 6 })
    await page.mouse.up()
  }
  const original = await bitmapDigest(canvas)
  await drag(16, 20, 96, 20)
  const ink = await bitmapDigest(canvas)
  const rectangle = group.getByRole('button', { name: 'Rectangle' })
  await rectangle.click()
  await drag(140, 115, 140, 90)
  expect(await bitmapDigest(canvas)).toBe(ink)
  await drag(140, 115, 40, 65)
  const framed = await bitmapDigest(canvas)
  await page.screenshot({
    path: join(directory, 'image-rectangle.png'),
    clip: { x: box.x - 10, y: box.y - 10, width: box.width + 20, height: box.height + 56 }
  })
  const pixels = await canvas.evaluate((el: HTMLCanvasElement) => {
    // Read from a copy so Chromium keeps the live drawing surface on the same raster backend.
    const copy = new OffscreenCanvas(el.width, el.height)
    const ctx = copy.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(el, 0, 0)
    return (
      [
        [120, 130],
        [280, 180],
        [120, 230],
        [80, 180],
        [120, 180]
      ] as const
    ).map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])
  })
  expect(pixels.slice(0, 4)).toEqual(Array(4).fill([220, 20, 60, 255]))
  expect(pixels[4]).toEqual([95, 158, 160, 255])
  await undo.click()
  expect(await bitmapDigest(canvas)).toBe(ink)
  await undo.click()
  expect(await bitmapDigest(canvas)).toBe(original)
  expect(await undo.isDisabled()).toBe(true)
  await page.mouse.click(440, 460)
  await picture.dblclick()
  await redo.click()
  expect(await bitmapDigest(canvas)).toBe(ink)
  await redo.click()
  expect(await bitmapDigest(canvas)).toBe(framed)
  expect(await redo.isDisabled()).toBe(true)
  await undo.click()
  await rectangle.click()
  await drag(40, 65, 140, 115)
  expect(await bitmapDigest(canvas)).toBe(framed)
  expect(await redo.isDisabled()).toBe(true)
  await group.getByRole('button', { name: 'Save' }).click()
  const edit = await page.evaluate(() => window.canvasImageSaveAttempts.at(-1)!)
  expect(edit.strokes).toHaveLength(2)
  expect(edit.strokes[1]!.points).toHaveLength(5)
  expect(edit.crop).toEqual({ x: 0, y: 0, width: 640, height: 340 })
})

it('keeps pen-only edits visible from release through the saved node refresh', async () => {
  const { page } = host
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html?defer-refresh')
  const picture = page.getByRole('button', { name: 'Edit canvas image' })
  const canvas = picture.locator('canvas')
  await canvas.waitFor()
  await picture.dblclick()
  const box = (await canvas.boundingBox())!
  const original = await bitmapDigest(canvas)
  await page.mouse.move(box.x + 12, box.y + 35)
  await page.mouse.down()
  await page.mouse.move(box.x + 128, box.y + 62, { steps: 5 })
  const ink = await bitmapDigest(canvas)
  expect(ink).not.toBe(original)
  await page.mouse.up()
  expect(await bitmapDigest(canvas)).toBe(ink)
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await save.click()
  await page.waitForFunction(() => !!window.publishCanvasImageEdit)
  expect(await bitmapDigest(canvas)).toBe(ink)
  await page.evaluate(() => window.publishCanvasImageEdit!())
  await save.waitFor({ state: 'hidden' })
  expect(await bitmapDigest(canvas)).toBe(ink)
  await picture.screenshot({ path: join(directory, 'saved-pen-drawing.png') })
})

it.each(['lost capture', 'release outside', 'missed release', 'secondary press'] as const)(
  'keeps the ink and starts a separate next stroke after a %s',
  async (interruption) => {
    const { page } = host
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html')
    const picture = page.getByRole('button', { name: 'Edit canvas image' })
    const canvas = picture.locator('canvas')
    await canvas.waitFor()
    await picture.dblclick()
    const box = (await canvas.boundingBox())!
    // The fixture displays the source at half its original pixel size.
    await page.mouse.move(box.x + 20, box.y + 30)
    await page.mouse.down()
    await page.mouse.move(box.x + 80, box.y + 30, { steps: 3 })
    const outside = interruption === 'lost capture' || interruption === 'release outside'
    if (outside) {
      await canvas.evaluate((el: HTMLCanvasElement) => {
        el.addEventListener('pointermove', (event) => el.releasePointerCapture(event.pointerId), {
          once: true
        })
      })
      if (interruption === 'lost capture') await page.mouse.move(box.x + 90, box.y + 30)
      await page.mouse.move(box.x + box.width + 12, box.y + 30)
    } else if (interruption === 'missed release') {
      // Model a release consumed outside the drawing surface.
      await canvas.evaluate((el) => {
        el.addEventListener('pointerup', (event) => event.stopPropagation(), { once: true })
        el.addEventListener('lostpointercapture', (event) => event.stopPropagation(), {
          once: true
        })
      })
    } else await page.mouse.down({ button: 'right' })
    await page.mouse.up()
    if (interruption === 'secondary press') await page.mouse.up({ button: 'right' })
    expect(await picture.getAttribute('aria-expanded')).toBe('true')
    await page.mouse.move(box.x + 20, box.y + 90)
    await page.mouse.down()
    await page.mouse.move(box.x + 95, box.y + 90, { steps: 3 })
    await page.mouse.up()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const strokes = await page.evaluate(() => window.canvasImageSaveAttempts.at(-1)?.strokes)
    expect(strokes).toHaveLength(2)
    const at = (x: number, y: number) => ({ x: expect.closeTo(x, 5), y: expect.closeTo(y, 5) })
    expect(strokes![0]!.points[0]).toEqual(at(40, 60))
    expect(strokes![0]!.points.at(-1)).toEqual(at(outside ? 640 : 160, 60))
    expect(strokes![1]!.points[0]).toEqual(at(40, 180))
    expect(strokes![1]!.points.at(-1)).toEqual(at(190, 180))
    expect(
      await canvas.evaluate((el: HTMLCanvasElement) => [
        ...el.getContext('2d')!.getImageData(75, 60, 1, 1).data
      ])
    ).toEqual([220, 20, 60, 255])
  }
)

it.each(['Crop', 'Pen', 'Rectangle', 'Undo', 'Redo', 'Cancel', 'Save', 'Delete canvas image'])(
  'animates the %s button on the image node',
  async (name) => {
    const { page } = host
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html')
    const picture = page.getByRole('button', { name: 'Edit canvas image' })
    const canvas = picture.locator('canvas')
    await canvas.waitFor()
    if (name !== 'Delete canvas image') await picture.dblclick()
    if (name === 'Undo' || name === 'Redo') {
      await canvas.click({ position: { x: 16, y: 16 } })
      if (name === 'Redo') await page.getByRole('button', { name: 'Undo' }).click()
    }
    const button = page.getByRole('button', { name, exact: true })
    const svg = button.locator('svg')
    if (name === 'Rectangle') {
      const square = await svg.evaluate((el: SVGSVGElement) => {
        const { width, height } = el.getBBox()
        return { width, height }
      })
      expect(square.width).toBeGreaterThan(0)
      expect(square.width).toBeCloseTo(square.height, 1)
    }
    const icon = await svg.elementHandle()
    try {
      const moving = page.waitForFunction(
        (root) =>
          [...root!.querySelectorAll('path,line,rect,g')].some((shape) => {
            const transform = getComputedStyle(shape).transform
            const stroke = parseFloat(shape.getAttribute('stroke-dasharray') ?? '')
            return (
              (transform !== 'none' && !new DOMMatrix(transform).isIdentity) ||
              (stroke > 0 && stroke < 0.99)
            )
          }),
        icon,
        { timeout: 1600 }
      )
      await Promise.all([moving, button.hover()])
    } finally {
      await icon?.dispose()
    }
  }
)

it.each(['light', 'dark'] as const)(
  'uses a rounded rectangular tool selection and neutral hover in %s mode',
  async (theme) => {
    const { page } = host
    await setElectronContentSize(host.application, { width: 460, height: 520 })
    await page.emulateMedia({
      colorScheme: theme,
      reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference'
    })
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html')
    await page.locator('html[data-theme="' + theme + '"]').waitFor()
    const picture = page.getByRole('button', { name: 'Edit canvas image' })
    await picture.locator('canvas').waitFor()
    const tools = page.getByRole('group', { name: 'Image tools' })
    const crop = tools.getByRole('button', { name: 'Crop' })
    const pen = tools.getByRole('button', { name: 'Pen' })
    const remove = page.getByRole('button', { name: 'Delete canvas image' })
    const selection = page.locator('[data-workbench-node-selection]')
    expect(await tools.count()).toBe(0)
    expect(await selection.count()).toBe(0)
    const colors = (button: Locator) =>
      button.evaluate((el) => ({
        ink: getComputedStyle(el.querySelector('svg')!).color,
        surface: getComputedStyle(el).backgroundColor
      }))
    await page.mouse.move(1, 1)
    const idle = await colors(remove)
    const bounds = await remove.boundingBox()
    const frame = (await picture.boundingBox())!
    expect(bounds!.x + bounds!.width).toBeLessThan(frame.x + frame.width)
    expect(bounds!.x).toBeGreaterThan(frame.x + frame.width / 2)
    expect(bounds!.y).toBeGreaterThan(frame.y)
    expect(bounds!.y - frame.y).toBeLessThan(8)
    await picture.click()
    await selection.waitFor({ state: 'visible' })
    expect(await tools.count()).toBe(0)
    await page.screenshot({ path: join(directory, 'image-selected-' + theme + '.png') })
    await picture.dblclick()
    await tools.and(page.locator('[data-surface-motion-state="open"]')).waitFor()
    const toolbar = (await tools.boundingBox())!
    expect(toolbar.y).toBeGreaterThanOrEqual(frame.y + frame.height)
    expect(toolbar.x + toolbar.width / 2).toBeCloseTo(frame.x + frame.width / 2, 0)
    expect(await tools.getByRole('button', { name: 'Delete canvas image' }).count()).toBe(0)
    const selected = tools.getByRole('button', { pressed: true })
    const selectionStyle = await selected.evaluate((el) => {
      const style = getComputedStyle(el)
      const radius = style.borderTopLeftRadius
      const cornerFraction = parseFloat(radius) / (radius.endsWith('%') ? 100 : el.clientWidth)
      return { cornerFraction, shadow: style.boxShadow }
    })
    expect(selectionStyle.cornerFraction).toBeLessThan(0.5)
    expect(selectionStyle.shadow).toBe('none')
    const selectedFill = (await colors(selected)).surface
    expect(selectedFill).not.toBe((await colors(crop)).surface)
    await selected.hover()
    expect((await colors(selected)).surface).toBe(selectedFill)
    const cropMoves = page.waitForFunction(() => {
      const path = document.querySelector('[data-icon-role="crop"] path')
      const transform = path && getComputedStyle(path).transform
      return transform && transform !== 'none' && Math.abs(new DOMMatrix(transform).e) > 0.1
    })
    await Promise.all([cropMoves, crop.hover()])
    const hovered = await colors(crop)
    expect(hovered.surface).not.toBe(selectedFill)
    await remove.hover()
    expect(await colors(remove)).toEqual(hovered)
    expect(hovered.ink).toEqual(idle.ink)
    expect(hovered.surface).not.toEqual(idle.surface)
    const rgb = hovered.surface.match(/\d+/g)!.slice(0, 3).map(Number)
    expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThan(12)
    expect(await remove.boundingBox()).toEqual(bounds)
    await page.screenshot({ path: join(directory, 'image-tools-' + theme + '.png') })
    await tools.screenshot({ path: join(directory, 'tool-selection-' + theme + '.png') })
    await crop.click()
    await page.keyboard.press('Tab')
    expect(await crop.getAttribute('aria-pressed')).toBe('true')
    expect(
      await pen.evaluate(
        (el) => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'
      )
    ).toBe(true)
    await page.mouse.click(440, 460)
    await tools.waitFor({ state: 'hidden' })
    expect(await selection.count()).toBe(0)
    await picture.click()
    expect(await tools.count()).toBe(0)
  }
)

it('places the editing tools above a picture when the lower edge has no room', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 460, height: 340 })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html')
  const picture = page.getByRole('button', { name: 'Edit canvas image' })
  await picture.locator('canvas').waitFor()
  await picture.dblclick()
  const tools = page.getByRole('group', { name: 'Image tools' })
  await tools.and(page.locator('[data-surface-motion-state="open"]')).waitFor()
  const bar = (await tools.boundingBox())!
  const pictureBox = (await picture.boundingBox())!
  expect(bar.y).toBeGreaterThanOrEqual(0)
  expect(bar.y + bar.height).toBeLessThan(pictureBox.y)
  await tools.getByRole('button', { name: 'Cancel' }).click()
  expect(await tools.count()).toBe(0)
})

it.each([
  ['below', 520, 'light', 'no-preference'],
  ['above', 340, 'dark', 'reduce']
] as const)(
  'fades the toolbar %s the image at full button size and reverses in place',
  async (side, height, colorScheme, reducedMotion) => {
    const { page } = host
    await setElectronContentSize(host.application, { width: 460, height })
    await page.clock.install()
    await page.emulateMedia({ colorScheme, reducedMotion })
    await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html')
    const picture = page.getByRole('button', { name: 'Edit canvas image' })
    await picture.locator('canvas').waitFor()
    const box = (await picture.boundingBox())!
    const open = () => page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
    const bar = page.locator('.canvas-image-tools')
    const frame = () => bar.evaluate(readToolbarFrame)
    const direction = side === 'below' ? -1 : 1
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 60_000))
    try {
      await open()
      await bar.waitFor({ state: 'attached' })
      await page.clock.runFor(64)
      const opening = await frame()
      await page.screenshot({ path: join(directory, 'toolbar-opening-' + side + '.png') })
      await page.clock.runFor(1_000)
      const visible = await frame()
      expect(visible).toMatchObject({ opacity: 1, inert: false, hit: true })
      expect(opening.opacity).toBeGreaterThan(0)
      expect(opening.opacity).toBeLessThan(1)
      expect(opening.buttonWidth).toBeCloseTo(visible.buttonWidth, 1)
      expect(direction * (opening.y - visible.y)).toBeGreaterThan(0)

      await page.keyboard.press('Escape')
      await page.clock.runFor(64)
      const closing = await frame()
      expect(closing.opacity).toBeGreaterThan(0)
      expect(closing.opacity).toBeLessThan(1)
      expect(closing.buttonWidth).toBeCloseTo(visible.buttonWidth, 1)
      expect(direction * (closing.y - visible.y)).toBeGreaterThan(0)
      expect(closing).toMatchObject({ inert: true, hit: false })
      await page.screenshot({ path: join(directory, 'toolbar-closing-' + side + '.png') })

      const liveBar = await bar.elementHandle()
      try {
        await open()
        expect(await bar.evaluate((el, previous) => el === previous, liveBar)).toBe(true)
        const reopened = await frame()
        expect(reopened.opacity).toBeCloseTo(closing.opacity, 3)
        expect(reopened.y).toBeCloseTo(closing.y, 1)
        expect(reopened.inert).toBe(false)
      } finally {
        await liveBar?.dispose()
      }
      await page.keyboard.press('Escape')
      await page.clock.runFor(1_000)
      expect(await bar.count()).toBe(0)
    } finally {
      await page.clock.resume()
    }
  }
)

it.each([
  ['Cancel', 520, 'below'],
  ['Save', 200, 'inside']
] as const)(
  'keeps the crop toolbar at its editing edge during %s',
  async (action, height, placement) => {
    const { page } = host
    await setElectronContentSize(host.application, { width: 460, height })
    await page.clock.install()
    await page.goto(
      host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html?edge&defer-refresh'
    )
    const picture = page.getByRole('button', { name: 'Edit canvas image' })
    await picture.locator('canvas').waitFor()
    await picture.press('Space')
    const bar = page.locator('.canvas-image-tools')
    await bar.getByRole('button', { name: 'Crop' }).click()
    await bar.and(page.locator('[data-surface-motion-state="open"]')).waitFor()
    expect(await page.locator('.canvas-image-tools-anchor').getAttribute('data-placement')).toBe(
      placement
    )
    const before = await bar.evaluate(readToolbarFrame)
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 60_000))
    try {
      await bar.getByRole('button', { name: action }).press('Enter')
      if (action === 'Save') await page.evaluate(() => window.publishCanvasImageEdit!())
      await bar.and(page.locator('[inert]')).waitFor({ state: 'attached' })
      await page.clock.runFor(64)
      const exiting = await bar.evaluate(readToolbarFrame)
      expect(exiting.x).toBeCloseTo(before.x, 1)
      expect(Math.abs(exiting.y - before.y)).toBeLessThanOrEqual(8)
      expect(await bar.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)).toBe(
        true
      )
      expect(await bar.locator('button[aria-pressed="true"]').getAttribute('aria-label')).toBe(
        'Crop'
      )
    } finally {
      await page.clock.resume()
    }
    await bar.waitFor({ state: 'detached' })
    expect(await picture.evaluate((el) => document.activeElement === el)).toBe(true)
  }
)

it('retains the visible crop after a failed write and restores keyboard focus after retry', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 460, height: 520 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html')
  await page.locator('html[data-theme="dark"]').waitFor()
  await page.locator('#root button').first().waitFor()
  const tools = page.getByRole('group', { name: 'Image tools' })
  const crop = tools.getByRole('button', { name: 'Crop' })
  const picture = page.getByRole('button', { name: 'Edit canvas image' })
  await picture.locator('canvas').waitFor()
  expect(await crop.count()).toBe(0)
  await picture.press('Space')
  await crop.press('Enter')
  expect(await crop.getAttribute('aria-pressed')).toBe('true')
  expect(await page.getByRole('dialog').count()).toBe(0)
  const stage = (await picture.locator('canvas').boundingBox())!
  await page.mouse.move(stage.x + 15, stage.y + 20)
  await page.mouse.down()
  await page.mouse.move(stage.x + stage.width * 0.7, stage.y + stage.height * 0.7)
  await page.mouse.up()
  const save = tools.getByRole('button', { name: 'Save', exact: true })
  await save.click()
  await page.getByRole('alert').waitFor()
  const dimensions = (await tools.boundingBox())!
  expect(dimensions.x).toBeGreaterThanOrEqual(0)
  expect(dimensions.x + dimensions.width).toBeLessThanOrEqual(460)
  const buttons = await tools.getByRole('button').all()
  for (const button of buttons) {
    const rect = (await button.boundingBox())!
    expect(rect.y).toBeGreaterThanOrEqual(dimensions.y)
    expect(rect.y + rect.height).toBeLessThanOrEqual(dimensions.y + dimensions.height)
  }
  await page.screenshot({ path: join(directory, 'editor-retry-dark.png') })
  await save.press('Enter')
  await save.waitFor({ state: 'hidden' })
  expect(await picture.evaluate((element) => element === document.activeElement)).toBe(true)
  const attempts = await page.evaluate(() => window.canvasImageSaveAttempts)
  expect(attempts).toHaveLength(2)
  expect(attempts[0]!.crop.x).toBeGreaterThan(0)
  expect(attempts[1]).toEqual(attempts[0])
})

it('keeps a zoomed edge toolbar reachable and maps cropped pen strokes back to original pixels', async () => {
  const { page } = host
  await setElectronContentSize(host.application, { width: 460, height: 520 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/canvasImageEditor.html?edge')
  const picture = page.getByRole('button', { name: 'Edit canvas image' })
  const stage = picture.locator('canvas')
  await stage.waitFor()
  const tools = page.getByRole('group', { name: 'Image tools' })
  const pen = tools.getByRole('button', { name: 'Pen' })
  const save = tools.getByRole('button', { name: 'Save' })
  const sidebar = (await page.getByRole('complementary').boundingBox())!
  await picture.press('Space')
  await tools.and(page.locator('[data-surface-motion-state="open"]')).waitFor()
  const box = (await tools.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(sidebar.x + sidebar.width)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(460)
  expect((await pen.boundingBox())!.width).toBeCloseTo(26, 0)
  const original = (await stage.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(original.y + original.height)
  await page.mouse.move(original.x + original.width * 0.6, original.y + original.height * 0.75)
  await page.mouse.down()
  await page.mouse.move(original.x + original.width * 0.8, original.y + original.height * 0.85, {
    steps: 5
  })
  await page.mouse.up()
  await page.mouse.click(440, 460)
  await tools.waitFor({ state: 'hidden' })
  expect(await page.evaluate(() => window.canvasImageSaveAttempts.length)).toBe(0)
  await picture.press('Space')
  await save.click()
  await page.getByRole('alert').waitFor()
  const [ink] = await page.evaluate(() => window.canvasImageSaveAttempts)
  expect(ink?.crop).toEqual({ x: 120, y: 60, width: 60, height: 100 })
  const stroke = ink!.strokes[0]!
  expect(Math.abs(stroke.points[0]!.x - 156)).toBeLessThan(2)
  expect(Math.abs(stroke.points[0]!.y - 135)).toBeLessThan(2)
  await tools.getByRole('button', { name: 'Cancel' }).click()
  await picture.press('Space')
  expect(await pen.getAttribute('aria-pressed')).toBe('true')
  await page.keyboard.press('Escape')
  await save.waitFor({ state: 'hidden' })
  await picture.press('Space')
  await tools.getByRole('button', { name: 'Crop' }).click()
  const full = (await stage.boundingBox())!
  expect(full.width / full.height).toBeCloseTo(640 / 340, 2)
  await page.mouse.move(full.x + full.width * 0.4, full.y + full.height * 0.45)
  await page.mouse.down()
  await page.mouse.move(full.x + full.width * 0.8, full.y + full.height * 0.9, { steps: 5 })
  await page.mouse.up()
  await save.click()
  await save.waitFor({ state: 'hidden' })
  const last = await page.evaluate(() => window.canvasImageSaveAttempts.at(-1)!)
  expect(last.crop.width).toBeGreaterThan(200)
  expect(last.crop.height).toBeGreaterThan(140)
  expect(last.strokes).toHaveLength(0)
  await page.screenshot({ path: join(directory, 'toolbar-edge-light.png') })
})
