// @vitest-environment node
import { mkdir } from 'node:fs/promises'
import type { Locator, Page } from 'playwright'
import { findVisibleBlankCanvasPoint } from '../support/e2eCanvasActions'
import { electronScenarioTimeoutMs, selectBlankCanvasAction } from '../support/e2eWorkbench'
import { startProjectTodoScenario } from '../support/projectTodoE2e'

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

async function pastePicture(page: Page) {
  const point = await findVisibleBlankCanvasPoint(page)
  await page.mouse.click(point.x, point.y)
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 160
    canvas.height = 100
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'blue'
    ctx.fillRect(0, 0, 160, 100)
    ctx.fillStyle = 'lime'
    ctx.fillRect(80, 0, 80, 100)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((v) => resolve(v!)))
    const data = new DataTransfer()
    data.items.add(new File([blob], 'sample.png', { type: blob.type }))
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
    )
  })
}

it(
  'pastes, crops, marks and restores the same canvas image at its moved position',
  async () => {
    const scenario = await startProjectTodoScenario()
    const { page } = scenario
    await selectBlankCanvasAction(page, '新建终端')
    await page.locator('.react-flow__node-terminal .terminal-node__title').waitFor()
    await pastePicture(page)
    const picture = page.getByRole('button', { name: '编辑画布图片' })
    await picture.waitFor({ timeout: 5000 })
    const image = picture.locator('canvas')
    expect((await pixels(image)).width).toBe(160)
    expect(
      await picture.evaluate((el) => {
        const bounds = el.getBoundingClientRect()
        return el.contains(
          document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
        )
      })
    ).toBe(true)
    await picture.dblclick()
    const dialog = page.getByRole('dialog', { name: '编辑画布图片' })
    const stage = dialog.locator('canvas')
    const box = (await stage.boundingBox())!
    async function stroke(x1: number, y1: number, x2: number, y2: number) {
      await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * x2, box.y + box.height * y2, { steps: 8 })
      await page.mouse.up()
    }
    await dialog.getByRole('button', { name: '裁剪', exact: true }).click()
    await stroke(0.55, 0.1, 0.95, 0.9)
    await dialog.getByRole('button', { name: '画笔', exact: true }).click()
    await stroke(0.6, 0.5, 0.9, 0.5)
    await mkdir('test-results/canvas-image', { recursive: true })
    await dialog.screenshot({ path: 'test-results/canvas-image/editor.png' })
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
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
    const remove = page.getByRole('button', { name: '删除画布图片' })
    await remove.waitFor()
    const control = (await remove.boundingBox())!
    expect(control.width).toBeGreaterThanOrEqual(23)
    expect(control.height).toBeCloseTo(control.width, 0)
    expect(await remove.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('50%')
    expect(await picture.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')
    const first = (await picture.boundingBox())!
    expect(control.x + control.width / 2).toBeGreaterThan(first.x + first.width / 2)
    expect(control.y + control.height / 2).toBeLessThan(first.y + first.height / 2)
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
    expect(await pixels(restored.locator('canvas'))).toEqual(saved)
    expect(
      await restored.evaluate((el) => el.closest<HTMLElement>('.react-flow__node')!.style.transform)
    ).toEqual(position)
    await restored.click()
    await restarted.page.screenshot({ path: 'test-results/canvas-image/restored.png' })
    await restarted.page.emulateMedia({ colorScheme: 'dark' })
    await restarted.page.locator('html[data-theme="dark"]').waitFor()
    await restarted.page.screenshot({ path: 'test-results/canvas-image/selected-dark.png' })
    await restarted.page.getByRole('button', { name: '删除画布图片' }).click()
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
    await first.dblclick()
    const editor = page.getByRole('dialog', { name: '编辑画布图片' })
    await editor.waitFor()
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Escape')
    await editor.waitFor({ state: 'hidden' })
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
  },
  electronScenarioTimeoutMs
)
