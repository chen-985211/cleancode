import type { Locator, Page } from 'playwright'
import {
  closeElectronApp,
  createE2eWorkbench,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources
} from './e2eWorkbench'

export async function startProjectTodoScenario({ openProject = true } = {}) {
  const workbench = await createE2eWorkbench('cleancode-project-todo')
  const resources: E2eScenarioResources = { workbench }
  onTestFinished(({ task }) =>
    teardownE2eScenario({
      resources,
      taskFailed: task.result?.state === 'fail',
      taskName: task.name
    })
  )

  async function launch() {
    const app = await launchApp(workbench)
    resources.electronApp = app
    const page = await app.firstWindow()
    resources.page = page
    await expectDesktopRuntime(page)
    return { app, page }
  }

  const desktop = await launch()
  if (openProject) {
    await desktop.page.getByRole('button', { name: '添加项目', exact: true }).click()
    await desktop.page.getByRole('button', { name: '打开待办清单', exact: true }).waitFor()
  } else {
    await desktop.page.getByRole('button', { name: '打开项目', exact: true }).waitFor()
  }
  return {
    ...desktop,
    async restart() {
      await closeElectronApp(resources.electronApp!)
      resources.electronApp = undefined
      resources.page = undefined
      return launch()
    }
  }
}

export async function traceTodoDrawer(button: Locator, opening: boolean) {
  return button.evaluate(async (control: HTMLButtonElement, open) => {
    const canvas = document.querySelector('.react-flow')!
    const opener = document.querySelector('.todo-opener')!
    const movingFrames: { canvasRight: number; exposed: number; openerRight: number }[] = []
    let coveredCanvas = false
    const deadline = performance.now() + 5000
    // This checks intermediate layout, not FPS. A suspended runner can otherwise
    // advance the spring past the whole slide between two browser frames.
    const requestFrame = window.requestAnimationFrame
    let previousFrame = performance.now()
    let motionTime = previousFrame
    window.requestAnimationFrame = (callback) =>
      requestFrame.call(window, (now) => {
        if (now > previousFrame) {
          motionTime += Math.min(now - previousFrame, 1000 / 30)
          previousFrame = now
        }
        callback(motionTime)
      })
    function finish() {
      if (movingFrames.length < 2) {
        throw new Error(
          `To-do drawer ${open ? 'opening' : 'closing'} had ${movingFrames.length} intermediate frames.`
        )
      }
      return { movingFrames, coveredCanvas }
    }
    try {
      control.click()
      while (performance.now() < deadline) {
        await new Promise(requestAnimationFrame)
        const drawer = document.getElementById('project-todo-drawer')
        if (!drawer) {
          if (!open) return finish()
          continue
        }
        const seam = canvas.getBoundingClientRect().right
        const bounds = drawer.getBoundingClientRect()
        const exposed = bounds.right - seam
        if (exposed > 1 && exposed < bounds.width - 1) {
          movingFrames.push({
            canvasRight: seam,
            exposed,
            openerRight: opener.getBoundingClientRect().right
          })
        }
        if (drawer.contains(document.elementFromPoint(seam - 12, bounds.y + bounds.height / 2))) {
          coveredCanvas = true
        }
        if (open && drawer.dataset.surfaceMotionState === 'open') return finish()
      }
      throw new Error('The to-do drawer did not finish its transition.')
    } finally {
      window.requestAnimationFrame = requestFrame
    }
  }, opening)
}

export async function captureTodoWithReferences(page: Page) {
  await page.getByRole('button', { name: '打开待办清单' }).click()
  await page.getByRole('button', { name: '记一条' }).click()
  const title = page.getByRole('textbox', { name: '待办内容' })
  await title.fill('调整筛选栏')
  await title.evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'https://example.org/filter')
    const bytes = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6qUAAAAASUVORK5CYII='
      ),
      (c) => c.charCodeAt(0)
    )
    data.items.add(new File([bytes], 'filter.png', { type: 'image/png' }))
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data })
    )
  })
  await page.getByRole('img', { name: '粘贴的截图' }).waitFor()
  await title.press('Escape')
}

export async function checkIndividualTodoDrops(
  page: Page,
  agent: Locator,
  imagePath: string,
  waitForInput: (marker: string) => Promise<string>
) {
  const console = agent.locator('.agent-console')
  const input = agent.locator('.xterm-helper-textarea:focus')
  const options = { targetPosition: { x: 30, y: 60 }, steps: 12 }
  const link = page.getByRole('link', { name: 'https://example.org/filter' })
  await link.dragTo(console, options)
  await input.waitFor()
  await page.keyboard.type('after-link')
  const linkInput = await waitForInput('after-link')
  expect(linkInput.split('after-send').at(-1)).toBe(
    '\x1b[200~https://example.org/filter\x1b[201~\rafter-link'
  )
  const attachment = page.locator('.todo-expanded .todo-thumbnail').nth(2)
  await attachment.scrollIntoViewIfNeeded()
  await attachment.getByRole('button', { name: '放大查看截图' }).dragTo(console, options)
  await input.waitFor()
  await page.keyboard.type('after-image')
  const imageInput = (await waitForInput('after-image')).split('after-link').at(-1)!
  expect(imageInput).toContain(imagePath)
  expect(imageInput.split('\x1b[200~')).toHaveLength(2)
  expect(imageInput.endsWith('\x1b[201~\rafter-image')).toBe(true)
}

export async function checkSelectedTextDrop(
  page: Page,
  agent: Locator,
  waitForInput: (marker: string) => Promise<string>,
  mode: 'fill' | 'send'
) {
  const field = page.locator(
    mode === 'fill' ? '.todo-expanded .todo-caption' : '.todo-expanded .todo-note'
  )
  const snippet = mode === 'fill' ? '筛选' : '完整'
  await field.scrollIntoViewIfNeeded()
  const box = await field.evaluate((el, text) => {
    const node = el.firstChild!
    const start = node.textContent!.indexOf(text)
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, start + text.length)
    const { left, right, top, height } = range.getBoundingClientRect()
    range.setStart(node, 0)
    range.setEnd(node, 1)
    const first = range.getBoundingClientRect()
    range.selectNodeContents(node)
    const fullRight = range.getBoundingClientRect().right
    return {
      left,
      right,
      y: top + height / 2,
      firstLeft: first.left,
      firstRight: first.right,
      fullRight,
      start
    }
  }, snippet)
  if (mode === 'send') await field.click()
  const { y } = box
  const middle = (box.left + box.right) / 2
  const consoleBounds = (await agent.locator('.agent-console').boundingBox())!
  const end = { x: consoleBounds.x + 30, y: consoleBounds.y + 60 }
  async function select(from: number, to: number) {
    const inset = Math.sign(to - from)
    await page.mouse.move(from + inset, y)
    await page.mouse.down()
    await page.mouse.move(to - inset, y, { steps: 8 })
    await page.mouse.up()
    return page.evaluate(() => window.getSelection()?.toString())
  }
  const original = mode === 'fill' ? '调整筛选栏' : '保留完整备注'
  let previous = mode === 'fill' ? 'after-fill' : 'after-image'
  const gestures = [middle, box.left, box.right].map((x) => ({
    from: box.left,
    to: box.right,
    x,
    text: snippet
  }))
  gestures.push({ from: box.fullRight, to: box.firstLeft, x: box.fullRight + 1, text: original })
  for (const [index, { from, to, x, text }] of gestures.entries()) {
    expect(await select(box.firstLeft, box.firstRight)).toBe(original[0])
    expect(await select(from, to)).toBe(text)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 12, y)
    await page.mouse.move(end.x, end.y, { steps: 8 })
    await page.mouse.up()
    await agent.locator('.xterm-helper-textarea:focus').waitFor()
    const marker = 'selected-' + mode + '-' + index
    await page.keyboard.type(marker)
    const received = await waitForInput(marker)
    expect(received.split(previous).at(-1)).toBe(
      '\x1b[200~' + text + '\x1b[201~' + (mode === 'send' ? '\r' : '') + marker
    )
    expect(await field.textContent()).toBe(original)
    previous = marker
  }
  expect(await select(box.firstLeft, box.firstRight)).toBe(original[0])
  expect(await select(box.left, box.right)).toBe(snippet)
  await page.mouse.click(middle, y)
  const editor = page.getByRole('textbox', { name: mode === 'fill' ? '待办内容' : '备注' })
  expect(
    await editor.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])
  ).toEqual([box.start + 1, box.start + 1])
  await editor.press('Escape')
}
