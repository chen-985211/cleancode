// @vitest-environment node
import { mkdir } from 'node:fs/promises'
import type { Locator } from 'playwright'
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

it(
  'pastes, crops, marks and restores the same canvas image at its moved position',
  async () => {
    const scenario = await startProjectTodoScenario()
    const { page } = scenario
    await selectBlankCanvasAction(page, '新建终端')
    await page.locator('.react-flow__node-terminal .terminal-node__title').waitFor()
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
    const first = (await picture.boundingBox())!
    await page.mouse.move(first.x + 6, first.y + 6)
    await page.mouse.down()
    await page.mouse.move(first.x + 56, first.y + 46, { steps: 8 })
    await page.mouse.up()
    await page.waitForFunction(
      (x) =>
        Number(
          document.querySelector<HTMLElement>('.canvas-image-object')?.getBoundingClientRect().x
        ) >
        x + 45,
      first.x
    )
    const position = await picture.evaluate((el: HTMLElement) => [el.style.left, el.style.top])
    const restarted = await scenario.restart()
    const restored = restarted.page.getByRole('button', { name: '编辑画布图片' })
    await restored.waitFor()
    expect(await pixels(restored.locator('canvas'))).toEqual(saved)
    expect(await restored.evaluate((el: HTMLElement) => [el.style.left, el.style.top])).toEqual(
      position
    )
    await restarted.page.screenshot({ path: 'test-results/canvas-image/restored.png' })
  },
  electronScenarioTimeoutMs
)
