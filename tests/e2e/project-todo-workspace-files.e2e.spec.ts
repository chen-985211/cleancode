// @vitest-environment node
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pollUntilState } from '../support/e2ePolling'
import { electronScenarioTimeoutMs } from '../support/e2eWorkbench'
import { setElectronContentSize } from '../support/e2eWindow'
import { startProjectTodoScenario, traceTodoDrawer } from '../support/projectTodoE2e'

it(
  'opens at the canvas edge at its own width and keeps the exposed files interactive',
  async () => {
    const { app, page } = await startProjectTodoScenario()
    await setElectronContentSize(app, { width: 1440, height: 820 })
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
    const directory = await page.evaluate(
      async () => (await window.cleancode!.listWorkbenches())[0]!.project.directory
    )
    const contents = Array.from({ length: 150 }, (_, index) => 'Line ' + index).join('\n')
    await writeFile(join(directory, 'notes.txt'), contents)
    const fileToggle = page.getByRole('button', { name: '文件', exact: true })
    await fileToggle.click()
    const files = page.locator('#workspace-files-panel')
    await files.getByRole('button', { name: 'notes.txt', exact: true }).click()
    const editor = files.getByRole('textbox', { name: '编辑 notes.txt' })
    const draft = 'Pending edit\n' + contents
    await editor.fill(draft)
    const scroll = files.locator('.workspace-file-editor__scroll')
    const scrollTop = await scroll.evaluate((el) => {
      el.scrollTop = 180
      return el.scrollTop
    })
    expect(scrollTop).toBeGreaterThan(0)
    const originalEditor = await editor.elementHandle()
    const fileBounds = (await files.boundingBox())!
    const canvas = page.locator('.react-flow').first()
    const canvasBounds = (await canvas.boundingBox())!
    const viewport = page.locator('.react-flow__viewport').first()
    const camera = await viewport.evaluate((el) => getComputedStyle(el).transform)
    const opener = page.locator('.todo-opener')
    const opening = await traceTodoDrawer(opener, true)
    const drawer = page.locator('#project-todo-drawer')
    const drawerBounds = { ...fileBounds, x: canvasBounds.x + canvasBounds.width, width: 428 }
    expect(await drawer.boundingBox()).toEqual(drawerBounds)
    expect(drawerBounds.width).toBeLessThan(fileBounds.width)
    expect(
      await drawer.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return [
          [rect.left + 20, rect.top + 10],
          [rect.right - 20, rect.bottom - 20]
        ].every(([x, y]) => el.contains(document.elementFromPoint(x, y)))
      })
    ).toBe(true)
    expect(opening.coveredCanvas).toBe(false)
    expect(opening.movingFrames.at(-1)!.exposed).toBeGreaterThan(opening.movingFrames[0]!.exposed)
    expect(await canvas.boundingBox()).toEqual(canvasBounds)
    expect(await viewport.evaluate((el) => getComputedStyle(el).transform)).toBe(camera)
    const close = drawer.getByRole('button', { name: '收起待办清单' })
    expect(await close.evaluate((el) => document.activeElement === el)).toBe(true)
    expect(await files.getByRole('tab', { name: 'notes.txt' }).count()).toBe(0)
    const filter = files.getByRole('searchbox')
    await filter.click()
    await filter.pressSequentially('notes')
    expect(await filter.inputValue()).toBe('notes')
    expect(await drawer.isVisible()).toBe(true)
    const zoom = page.getByRole('button', { name: '放大画布' })
    await zoom.click({ trial: true })
    await zoom.focus()
    expect(await zoom.evaluate((el) => document.activeElement === el)).toBe(true)
    const resize = drawer.getByRole('separator', { name: '调整清单宽度' })
    const edge = drawerBounds.x + drawerBounds.width - 2
    const middle = drawerBounds.y + drawerBounds.height / 2
    await page.mouse.move(edge, middle)
    await page.mouse.down()
    await page.mouse.move(edge + 16, middle, { steps: 4 })
    await page.mouse.up()
    expect(await drawer.boundingBox()).toEqual({ ...drawerBounds, width: drawerBounds.width + 16 })
    expect(await files.boundingBox()).toEqual(fileBounds)
    await resize.press('ArrowLeft')
    expect(await drawer.boundingBox()).toEqual(drawerBounds)
    const closing = await traceTodoDrawer(close, false)
    expect(closing.movingFrames.at(-1)!.exposed).toBeLessThan(closing.movingFrames[0]!.exposed)
    for (const { canvasRight } of [...opening.movingFrames, ...closing.movingFrames]) {
      expect(canvasRight).toBe(canvasBounds.x + canvasBounds.width)
    }
    expect(await opener.evaluate((el) => document.activeElement === el)).toBe(true)
    expect(await originalEditor!.evaluate((el) => el.isConnected)).toBe(true)
    expect(await editor.inputValue()).toBe(draft)
    expect(await scroll.evaluate((el) => el.scrollTop)).toBe(scrollTop)
  },
  electronScenarioTimeoutMs
)

it(
  'anchors at the canvas right edge and restores the preferred width and draft across layouts',
  async () => {
    const { app, page } = await startProjectTodoScenario()
    await setElectronContentSize(app, { width: 1440, height: 820 })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    const opener = page.locator('.todo-opener')
    await opener.click()
    const drawer = page.locator('#project-todo-drawer[data-surface-motion-state="open"]')
    const canvas = page.locator('.react-flow').first()
    const resize = drawer.getByRole('separator')
    await resize.press('ArrowLeft')
    const oldWidth = (await drawer.boundingBox())!.width
    expect(oldWidth).toBe(444)
    const leftEdge = (el: HTMLElement) => el.getBoundingClientRect().left
    const rightEdge = (el: HTMLElement) => el.getBoundingClientRect().right
    expect(await drawer.evaluate(leftEdge)).toBe(await canvas.evaluate(rightEdge))
    await drawer.getByRole('button', { name: '记一条' }).click()
    const title = drawer.getByRole('textbox', { name: '待办内容' })
    await title.fill('Keep this to-do open')
    const originalTitle = await title.elementHandle()
    const fileToggle = page.getByRole('button', { name: '文件', exact: true })
    await fileToggle.click()
    const files = page.locator('#workspace-files-panel')
    const expectFileOverlay = (narrow = false) =>
      pollUntilState({
        description: 'the drawer at the canvas edge with file controls exposed',
        observe: async () => ({
          files: await files.boundingBox(),
          todo: await drawer.boundingBox()
        }),
        accept: ({ files, todo }) =>
          !!files &&
          !!todo &&
          files.x === todo.x &&
          todo.width < files.width &&
          (narrow ? todo.width < oldWidth : todo.width === oldWidth),
        timeoutMs: 5000
      })
    await expectFileOverlay()
    expect
      .soft(await files.getByRole('searchbox').evaluate((el) => el === document.activeElement))
      .toBe(true)
    await setElectronContentSize(app, { width: 1024, height: 720 })
    await expectFileOverlay(true)
    await files.getByRole('button', { name: '收起文件侧栏' }).click()
    await files.waitFor({ state: 'detached' })
    expect.soft(await fileToggle.evaluate((el) => el === document.activeElement)).toBe(true)
    // The status bar still needs space after the files panel closes. Its controls vary by platform.
    const narrowLimit = Number(await resize.getAttribute('aria-valuemax'))
    expect((await drawer.boundingBox())!.width).toBe(Math.min(oldWidth, narrowLimit))
    expect(await drawer.evaluate(leftEdge)).toBe(await canvas.evaluate(rightEdge))
    await fileToggle.click({ trial: true })
    await page.getByRole('button', { name: '收藏模板', exact: true }).click({ trial: true })

    await setElectronContentSize(app, { width: 1440, height: 820 })
    await pollUntilState({
      description: 'the preferred drawer width once the canvas has room again',
      observe: async () => (await drawer.boundingBox())?.width,
      accept: (width) => width === oldWidth,
      timeoutMs: 5000
    })
    expect(await drawer.evaluate(leftEdge)).toBe(await canvas.evaluate(rightEdge))
    expect(await originalTitle!.evaluate((el) => el.isConnected)).toBe(true)
    expect(await title.inputValue()).toBe('Keep this to-do open')
    await drawer.getByRole('button', { name: '收起待办清单' }).press('Escape')
    await drawer.waitFor({ state: 'hidden' })
  },
  electronScenarioTimeoutMs
)

it(
  'keeps a keyboard entry and navigates only exposed file tabs while the drawer covers the active tab',
  async () => {
    const { app, page } = await startProjectTodoScenario()
    await setElectronContentSize(app, { width: 2016, height: 900 })
    const directory = await page.evaluate(
      async () => (await window.cleancode!.listWorkbenches())[0]!.project.directory
    )
    const paths = Array.from({ length: 5 }, (_, index) => `document-number-${index + 1}.txt`)
    await Promise.all(paths.map((path) => writeFile(join(directory, path), path)))
    await page.getByRole('button', { name: '文件', exact: true }).click()
    const files = page.locator('#workspace-files-panel')
    for (const path of paths) await files.getByRole('button', { name: path, exact: true }).click()
    const selected = files.getByRole('tab', { name: paths[0], exact: true })
    await selected.click()
    await page.locator('.todo-opener').click()
    const drawer = page.locator('#project-todo-drawer[data-surface-motion-state="open"]')
    await drawer.waitFor()
    expect(await selected.count()).toBe(0)
    const tabs = files.getByRole('tab')
    expect(await tabs.count()).toBeGreaterThanOrEqual(2)
    const first = tabs.first(),
      last = tabs.last()
    const tabState = (el: HTMLElement) => ({
      focused: el === document.activeElement,
      selected: el.getAttribute('aria-selected')
    })
    expect.soft(await first.evaluate((el) => el.tabIndex)).toBe(0)
    await first.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    expect(await first.evaluate((el) => el === document.activeElement)).toBe(true)
    await first.press('End')
    expect(await last.evaluate(tabState)).toEqual({ focused: true, selected: 'true' })
    await last.press('Home')
    expect.soft(await first.evaluate(tabState)).toEqual({ focused: true, selected: 'true' })
    await first.focus()
    await first.press('ArrowLeft')
    expect.soft(await last.evaluate(tabState)).toEqual({ focused: true, selected: 'true' })
    await last.press('ArrowRight')
    expect.soft(await first.evaluate(tabState)).toEqual({ focused: true, selected: 'true' })
    await page.screenshot({ path: 'test-results/todo-review-fixes/file-tabs.png', scale: 'css' })
    await drawer.getByRole('button', { name: '收起待办清单' }).click()
    await drawer.waitFor({ state: 'detached' })
    expect(await tabs.count()).toBe(paths.length)
    expect(
      await tabs.evaluateAll((elements) =>
        elements.filter((el) => el.tabIndex === 0).map((el) => el.getAttribute('aria-selected'))
      )
    ).toEqual(['true'])
  },
  electronScenarioTimeoutMs
)
