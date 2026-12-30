// @vitest-environment node
import { mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import type { ElectronApplication, Locator, Page } from 'playwright'
import { findVisibleBlankCanvasPoint } from '../support/e2eCanvasActions'
import { electronScenarioTimeoutMs, selectBlankCanvasAction } from '../support/e2eWorkbench'
import { startProjectTodoScenario } from '../support/projectTodoE2e'
import { waitForCanvasViewportToSettle } from '../support/terminalSelectionE2e'

async function bitmapDigest(canvas: Locator) {
  return createHash('sha256')
    .update(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL()))
    .digest('hex')
}

async function pixels(canvas: Locator) {
  return canvas.evaluate((element: HTMLCanvasElement) => {
    const { width, height } = element
    const ctx = element.getContext('2d')!
    return {
      width,
      height,
      edge: [...ctx.getImageData(5, 5, 1, 1).data],
      middle: [...ctx.getImageData(Math.floor(width / 2), Math.floor(height / 2), 1, 1).data]
    }
  })
}

async function expectInsetRemove(picture: Locator, remove: Locator) {
  const image = (await picture.boundingBox())!
  const button = (await remove.boundingBox())!
  expect(button.x).toBeGreaterThan(image.x + image.width / 2)
  expect(button.x + button.width).toBeLessThan(image.x + image.width)
  expect(button.y).toBeGreaterThan(image.y)
  expect(button.y + button.height).toBeLessThan(image.y + image.height)
  expect(button.width).toBeCloseTo(button.height, 0)
  expect(await remove.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('50%')
}

async function pastePicture(page: Page) {
  const point = await findVisibleBlankCanvasPoint(page)
  await page.mouse.click(point.x, point.y)
  await pasteAtFocus(page)
}

async function samplePngBytes(page: Page) {
  return page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 160
    canvas.height = 100
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'blue'
    ctx.fillRect(0, 0, 160, 100)
    ctx.fillStyle = 'lime'
    ctx.fillRect(80, 0, 80, 100)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((v) => resolve(v!)))
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  })
}

async function pasteAtFocus(page: Page, send = () => page.keyboard.press('ControlOrMeta+v')) {
  await page.evaluate(
    (bytes) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], 'sample.png', { type: 'image/png' }))
      // Let Electron choose the event target. Supply only the payload to leave the OS clipboard intact.
      window.addEventListener(
        'paste',
        (event) => {
          if (event.isTrusted) Object.defineProperty(event, 'clipboardData', { value: data })
        },
        { capture: true, once: true }
      )
    },
    await samplePngBytes(page)
  )
  await send()
}

const hostedClipboard = process.env.RUNNER_ENVIRONMENT === 'github-hosted'
const imageSource = hostedClipboard ? 'system clipboard PNG' : 'fixture PNG'

async function withImageClipboard(
  app: ElectronApplication,
  page: Page,
  check: (paste: (send?: () => Promise<void>) => Promise<void>) => Promise<void>
) {
  const shortcut = () => page.keyboard.press('ControlOrMeta+v')
  if (!hostedClipboard) return check((send = shortcut) => pasteAtFocus(page, send))

  // Hosted E2E jobs have an isolated desktop. Local runs keep the user's clipboard untouched.
  const restore = await app.evaluateHandle(({ clipboard }) => {
    if (!clipboard.availableFormats().length) return () => clipboard.clear()
    const image = clipboard.readImage()
    const previous = {
      text: clipboard.readText() || undefined,
      html: clipboard.readHTML() || undefined,
      rtf: clipboard.readRTF() || undefined,
      image: image.isEmpty() ? undefined : image,
      bookmark:
        process.platform === 'linux' ? undefined : clipboard.readBookmark().title || undefined
    }
    return () => clipboard.write(previous)
  })
  try {
    await app.evaluate(
      ({ clipboard, nativeImage }, bytes) => {
        clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(bytes)))
      },
      await samplePngBytes(page)
    )
    await check((send = shortcut) => send())
  } finally {
    await restore.evaluate((restoreClipboard) => restoreClipboard())
    await restore.dispose()
  }
}

it(
  `pastes a ${imageSource} on the active workspace when the native shortcut targets the page`,
  async ({ task }) => {
    const { app, page } = await startProjectTodoScenario()
    await page.locator('.react-flow__pane').waitFor()
    const nativePaste = await page.evaluateHandle(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      document.getSelection()?.removeAllRanges()
      const target = new Promise<string>((resolve) => {
        window.addEventListener('paste', (event) => resolve((event.target as Node).nodeName), {
          capture: true,
          once: true
        })
      })
      return { target }
    })
    await withImageClipboard(app, page, async (paste) => {
      await paste()
      const picture = page.getByRole('button', { name: '编辑画布图片' })
      await picture.locator('canvas').waitFor({ timeout: 5000 })
      expect(await pixels(picture.locator('canvas'))).toEqual({
        width: 160,
        height: 100,
        edge: [0, 0, 255, 255],
        middle: [0, 255, 0, 255]
      })
      expect(await picture.getAttribute('aria-expanded')).toBe('false')
      await page.waitForFunction(() => document.activeElement?.matches('.canvas-image-object'))
      Object.assign(task.meta, { pasteTarget: await nativePaste.evaluate(({ target }) => target) })
    })
    await nativePaste.dispose()
  },
  electronScenarioTimeoutMs
)

it(
  `keeps terminal paste local and routes the next ${imageSource} to the canvas after panning`,
  async () => {
    const { app, page } = await startProjectTodoScenario()
    await selectBlankCanvasAction(page, '新建终端')
    const input = page.locator(
      '.react-flow__node-terminal [data-terminal-attached-session-id] .xterm-helper-textarea'
    )
    await input.focus()
    await withImageClipboard(app, page, async (paste) => {
      // xterm consumes Ctrl+V as terminal input on Windows and Linux.
      await paste(() =>
        app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.paste())
      )
      await page.getByText('终端不接受图片数据', { exact: true }).waitFor({ timeout: 5000 })
      const picture = page.getByRole('button', { name: '编辑画布图片' })
      expect(await picture.count()).toBe(0)

      const point = await findVisibleBlankCanvasPoint(page)
      await page.mouse.move(point.x, point.y)
      await page.mouse.down()
      await page.mouse.move(point.x + 30, point.y + 15, { steps: 5 })
      await page.mouse.up()
      await paste()
      await picture.locator('canvas').waitFor({ timeout: 5000 })
      expect(await picture.count()).toBe(1)
    })
  },
  electronScenarioTimeoutMs
)

it(
  'selects a normal paste for Delete and preserves the focused draft when pasting during editing',
  async () => {
    const { page } = await startProjectTodoScenario()
    await pastePicture(page)
    const pictures = page.getByRole('button', { name: '编辑画布图片' })
    const first = pictures.first()
    await first.locator('canvas').waitFor()
    await first.click()
    const firstId = await first.evaluate((el) =>
      el.closest('.react-flow__node')!.getAttribute('data-id')
    )
    await pasteAtFocus(page)
    await page.waitForFunction((id) => {
      const focused = document.activeElement
      const node = focused?.closest('.react-flow__node-image')
      return (
        focused?.matches('.canvas-image-object') &&
        node?.classList.contains('selected') &&
        node.getAttribute('data-id') !== id
      )
    }, firstId)
    await page.keyboard.press('Delete')
    await page.waitForFunction(
      () => document.querySelectorAll('.react-flow__node-image').length === 1
    )
    expect(
      await first.evaluate((el) => el.closest('.react-flow__node')!.getAttribute('data-id'))
    ).toBe(firstId)
    await first.dblclick()
    await first.locator('canvas').click({ position: { x: 12, y: 12 } })
    const draft = await bitmapDigest(first.locator('canvas'))
    const viewport = page.locator('.react-flow__viewport')
    const transform = await viewport.evaluate((el) => getComputedStyle(el).transform)
    await pasteAtFocus(page)
    await pictures.nth(1).locator('canvas').waitFor()
    expect(await first.getAttribute('aria-expanded')).toBe('true')
    expect(await first.evaluate((el) => document.activeElement === el)).toBe(true)
    expect(await viewport.evaluate((el) => getComputedStyle(el).transform)).toBe(transform)
    const pen = page.getByRole('button', { name: '画笔', exact: true })
    await pen.focus()
    await pasteAtFocus(page)
    await pictures.nth(2).locator('canvas').waitFor()
    expect(await pen.evaluate((el) => document.activeElement === el)).toBe(true)
    expect(await viewport.evaluate((el) => getComputedStyle(el).transform)).toBe(transform)
    const save = page.getByRole('button', { name: '保存', exact: true })
    await save.click()
    await save.waitFor({ state: 'hidden' })
    expect(await bitmapDigest(first.locator('canvas'))).toBe(draft)
  },
  electronScenarioTimeoutMs
)

it(
  'shows the same pen-only drawing on release, save and workspace restart',
  async () => {
    const scenario = await startProjectTodoScenario()
    const { page } = scenario
    await pastePicture(page)
    const picture = page.getByRole('button', { name: '编辑画布图片' })
    const image = picture.locator('canvas')
    await image.waitFor()
    const original = await bitmapDigest(image)
    await picture.dblclick()
    const box = (await image.boundingBox())!
    let drawn = original
    for (const y of [0.3, 0.7]) {
      await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * y)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * y, { steps: 5 })
      const pressed = await bitmapDigest(image)
      expect(pressed).not.toBe(drawn)
      await page.mouse.up()
      expect(await bitmapDigest(image)).toBe(pressed)
      drawn = pressed
    }
    const save = page.getByRole('button', { name: '保存', exact: true })
    await save.click()
    await save.waitFor({ state: 'hidden' })
    expect(await bitmapDigest(image)).toBe(drawn)
    const restored = await scenario.restart()
    const saved = restored.page.getByRole('button', { name: '编辑画布图片' }).locator('canvas')
    await saved.waitFor()
    expect(await bitmapDigest(saved)).toBe(drawn)
  },
  electronScenarioTimeoutMs
)

it(
  'pastes, crops, marks and restores the same canvas image at its moved position',
  async () => {
    const scenario = await startProjectTodoScenario()
    const { page } = scenario
    await selectBlankCanvasAction(page, '新建终端')
    // Creation moves the canvas and takes keyboard focus after the title is mounted.
    // Pick the paste target only once the terminal has received that initial focus.
    await page
      .locator(
        '.react-flow__node-terminal [data-terminal-attached-session-id] .xterm-helper-textarea:focus'
      )
      .waitFor({ state: 'attached' })
    await waitForCanvasViewportToSettle(page)
    await pastePicture(page)
    const picture = page.getByRole('button', { name: '编辑画布图片' })
    await picture.waitFor({ timeout: 5000 })
    const image = picture.locator('canvas')
    expect((await pixels(image)).width).toBe(160)
    const tools = page.getByRole('group', { name: '图片工具' })
    const crop = tools.getByRole('button', { name: '裁剪' })
    const pen = tools.getByRole('button', { name: '画笔' })
    const rectangle = tools.getByRole('button', { name: '矩形框' })
    const undo = tools.getByRole('button', { name: '撤销' })
    const redo = tools.getByRole('button', { name: '重做' })
    const save = tools.getByRole('button', { name: '保存' })
    const remove = page.getByRole('button', { name: '删除画布图片' })
    await picture.click()
    expect(await picture.getAttribute('aria-pressed')).toBe('true')
    await page.locator('.react-flow__node-image [data-workbench-node-selection]').waitFor()
    expect(await tools.count()).toBe(0)
    await expectInsetRemove(picture, remove)
    await remove.press('Shift+Tab')
    expect(
      await picture.evaluate(
        (el) => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'
      )
    ).toBe(true)
    expect(
      await picture.evaluate((el) => {
        const bounds = el.getBoundingClientRect()
        return el.contains(
          document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
        )
      })
    ).toBe(true)
    const nodePosition = () =>
      picture.evaluate((el) => el.closest<HTMLElement>('.react-flow__node')!.style.transform)
    const beforeEdit = await nodePosition()
    async function stroke(x1: number, y1: number, x2: number, y2: number) {
      const box = (await image.boundingBox())!
      await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * x2, box.y + box.height * y2, { steps: 8 })
      await page.mouse.up()
    }
    await picture.dblclick()
    await crop.click()
    expect(await page.getByRole('dialog').count()).toBe(0)
    await stroke(0.55, 0.1, 0.95, 0.9)
    await pen.click()
    await undo.click()
    expect((await pixels(image)).width).toBe(160)
    await redo.click()
    const preview = (await image.boundingBox())!
    expect((await tools.boundingBox())!.y).toBeGreaterThanOrEqual(preview.y + preview.height)
    await stroke(0.2, 0.5, 0.8, 0.5)
    const freehand = await bitmapDigest(image)
    await rectangle.click()
    await stroke(0.15, 0.2, 0.85, 0.75)
    const framed = await bitmapDigest(image)
    expect(framed).not.toBe(freehand)
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
    await picture.press(modifier + '+z')
    expect(await bitmapDigest(image)).toBe(freehand)
    await picture.press(modifier + '+Shift+z')
    expect(await bitmapDigest(image)).toBe(framed)
    await mkdir('test-results/canvas-image', { recursive: true })
    await page.screenshot({ path: 'test-results/canvas-image/editor.png' })
    await save.click()
    await save.waitFor({ state: 'hidden' })
    expect(await nodePosition()).toBe(beforeEdit)
    expect(await bitmapDigest(image)).toBe(framed)
    const saved = await pixels(image)
    expect(saved.width).toBeCloseTo(64, -1)
    expect(saved.height).toBeCloseTo(80, -1)
    expect(saved.edge).toEqual([0, 255, 0, 255])
    expect(saved.middle).not.toEqual(saved.edge)
    await picture.dblclick()
    await stroke(0.1, 0.1, 0.7, 0.7)
    await page.keyboard.press('Escape')
    expect(await pixels(image)).toEqual(saved)
    await picture.click()
    await page.locator('.react-flow__node-image.selected').waitFor({ timeout: 2500 })
    expect(await tools.count()).toBe(0)
    await expectInsetRemove(picture, remove)
    const first = (await picture.boundingBox())!
    await page.mouse.move(first.x + 6, first.y + 6)
    await page.mouse.down()
    await page.mouse.move(first.x + 56, first.y + 46, { steps: 8 })
    const firstDrop = (await picture.boundingBox())!
    expect(firstDrop.x - first.x).toBeGreaterThan(35)
    expect(firstDrop.y - first.y).toBeGreaterThan(25)
    await page.mouse.up()
    const second = (await picture.boundingBox())!
    expect(second.x).toBeCloseTo(firstDrop.x, 0)
    expect(second.y).toBeCloseTo(firstDrop.y, 0)
    await page.mouse.move(second.x + 6, second.y + 6)
    await page.mouse.down()
    await page.mouse.move(second.x + 36, second.y + 24, { steps: 5 })
    const lastDrop = (await picture.boundingBox())!
    expect(lastDrop.x - second.x).toBeGreaterThan(18)
    await page.mouse.up()
    const moved = (await picture.boundingBox())!
    expect(moved.x).toBeCloseTo(lastDrop.x, 0)
    expect(moved.y).toBeCloseTo(lastDrop.y, 0)
    const position = await picture.evaluate(
      (el) => el.closest<HTMLElement>('.react-flow__node')!.style.transform
    )
    const restarted = await scenario.restart()
    const restored = restarted.page.getByRole('button', { name: '编辑画布图片' })
    await restored.waitFor()
    expect(await bitmapDigest(restored.locator('canvas'))).toBe(framed)
    expect(await pixels(restored.locator('canvas'))).toEqual(saved)
    expect(
      await restored.evaluate((el) => el.closest<HTMLElement>('.react-flow__node')!.style.transform)
    ).toEqual(position)
    await restored.click()
    await restarted.page.screenshot({ path: 'test-results/canvas-image/restored.png' })
    await restarted.page.emulateMedia({ colorScheme: 'dark' })
    await restarted.page.locator('html[data-theme="dark"]').waitFor()
    const restoredRemove = restarted.page.getByRole('button', { name: '删除画布图片' })
    await expectInsetRemove(restored, restoredRemove)
    expect(await restarted.page.getByRole('group', { name: '图片工具' }).count()).toBe(0)
    await restarted.page.screenshot({ path: 'test-results/canvas-image/selected-dark.png' })
    await restoredRemove.click()
    await restored.waitFor({ state: 'detached' })
    expect(
      await restarted.page.evaluate(() => document.activeElement?.matches('.canvas-surface'))
    ).toBe(true)
    await restarted.page.reload()
    await restarted.page.locator('.react-flow__node-terminal').first().waitFor()
    expect(
      await restarted.page.evaluate(async () => {
        const api = window.cleancode!
        const [workbench] = await api.listWorkbenches()
        return api.canvasImages!.list({
          projectId: workbench!.project.id,
          workspaceId: workbench!.graph.workspaceId
        })
      })
    ).toEqual([])
  },
  electronScenarioTimeoutMs
)

it(
  'routes Delete to the selected image and keeps the terminal dependency and other image intact',
  async () => {
    const { page } = await startProjectTodoScenario()
    const edgeId = await page.evaluate(async () => {
      const api = window.cleancode!
      const [workbench] = await api.listWorkbenches()
      const scope = {
        projectDirectory: workbench!.project.directory,
        workspaceId: workbench!.graph.workspaceId
      }
      const source = await api.createTerminalBlock({
        ...scope,
        name: 'Source',
        description: '',
        position: { x: 20, y: 16 }
      })
      const target = await api.createTerminalBlock({
        ...scope,
        name: 'Target',
        description: '',
        position: { x: 1000, y: 16 }
      })
      const connected = await api.connectTerminalBlocks({
        ...scope,
        sourceBlockId: source.blocks[0]!.id,
        targetBlockId: target.blocks[1]!.id
      })
      await api.updateGraphViewport({ ...scope, viewport: { x: 12, y: 10, zoom: 0.5 } })
      return connected.connections![0]!.id
    })
    await page.reload()
    const edge = page.locator('.react-flow__edge .react-flow__edge-path')
    await edge.waitFor({ state: 'attached' })
    await pastePicture(page)
    const pictures = page.getByRole('button', { name: '编辑画布图片' })
    await pictures.first().waitFor()
    await pastePicture(page)
    await pictures.nth(1).waitFor()
    const point = await edge.evaluate((path: SVGPathElement) => {
      const transform = path.getScreenCTM()!
      for (let step = 2; step < 19; step++) {
        const p = path
          .getPointAtLength((path.getTotalLength() * step) / 20)
          .matrixTransform(transform)
        if (document.elementFromPoint(p.x, p.y)?.closest('.react-flow__edge'))
          return { x: p.x, y: p.y }
      }
      throw new Error('Expected a visible dependency segment')
    })
    await page.mouse.click(point.x, point.y)
    await page.locator('.react-flow__edge.selected').waitFor({ state: 'attached' })
    const first = pictures.first()
    const tools = page
      .locator('.react-flow__node-image')
      .first()
      .getByRole('group', { name: '图片工具' })
    await first.dblclick()
    await tools.getByRole('button', { name: '保存' }).waitFor()
    await page.keyboard.press('Backspace')
    expect(await pictures.count()).toBe(2)
    await page.keyboard.press('Escape')
    await tools.getByRole('button', { name: '保存' }).waitFor({ state: 'hidden' })
    await first.click()
    const removeId = await first.evaluate((el) =>
      el.closest('.react-flow__node')!.getAttribute('data-id')
    )
    await page.keyboard.press('Delete')
    await page.waitForFunction(
      () => document.querySelectorAll('.react-flow__node-image').length === 1
    )
    expect(
      await pictures
        .first()
        .evaluate((el) => el.closest('.react-flow__node')!.getAttribute('data-id'))
    ).not.toBe(removeId)
    expect(
      await page.evaluate(async () =>
        (await window.cleancode!.listWorkbenches())[0]!.graph.connections?.map((edge) => edge.id)
      )
    ).toEqual([edgeId])

    await page.emulateMedia({ reducedMotion: 'reduce' })
    const fit = page.getByRole('button', { name: '适应画布', exact: true })
    await fit.click()
    await pictures.first().click()
    await page.locator('.react-flow__node-image.selected').waitFor()
    const selectionBorder = (veil: Locator) => veil.evaluate((el) => getComputedStyle(el).border)
    const imageBorder = await selectionBorder(
      page.locator('.react-flow__node-image [data-workbench-node-selection]')
    )
    const terminal = page.locator('.react-flow__node-terminal').first()
    await terminal.locator('.terminal-node__title strong').click()
    await page.locator('.react-flow__node-terminal.selected').waitFor()
    expect(await selectionBorder(terminal.locator('[data-workbench-node-selection]'))).toBe(
      imageBorder
    )
    expect(
      await page.locator('.react-flow__node-image [data-workbench-node-selection]').count()
    ).toBe(0)
    expect(await pictures.first().getAttribute('aria-pressed')).toBe('false')
    expect(await page.locator('.react-flow__node.selected').count()).toBe(1)
    await fit.click()
    await pictures.first().click()
    await page.locator('.react-flow__node-image.selected').waitFor()
    expect(await page.locator('.react-flow__node.selected').count()).toBe(1)
  },
  electronScenarioTimeoutMs
)
