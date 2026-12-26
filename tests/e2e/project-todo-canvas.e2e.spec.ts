// @vitest-environment node
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { findVisibleBlankCanvasPoint } from '../support/e2eCanvasActions'
import { pollUntilState } from '../support/e2ePolling'
import { electronScenarioTimeoutMs, selectBlankCanvasAction } from '../support/e2eWorkbench'
import { setElectronContentSize } from '../support/e2eWindow'
import { startProjectTodoScenario, traceTodoDrawer } from '../support/projectTodoE2e'
import { waitForCreatedWorkbenchNodeResult } from '../support/workbenchNodeCreationE2e'

it(
  'opens the current project list, follows project switches and refreshes the owning drawer',
  async () => {
    const { app, page } = await startProjectTodoScenario({ openProject: false })
    const add = page.getByRole('button', { name: '添加项目', exact: true })
    const open = page.getByRole('button', { name: '打开待办清单', exact: true })
    const drawer = page.getByRole('complementary', { name: '待办清单' })
    const close = drawer.getByRole('button', { name: '收起待办清单' })
    expect(await open.count()).toBe(0)
    await add.click()
    await open.click()
    const first = await page.evaluate(
      async () => (await window.cleancode!.listWorkbenches())[0]!.project
    )
    const id = crypto.randomUUID()
    async function saveRow(projectId: string, text: string) {
      await page.evaluate(
        async ({ projectId, id, text }) => {
          await window.cleancode!.saveTodo({
            projectId,
            draft: { id, text, note: '', links: [], images: [], status: 'todo' }
          })
        },
        { projectId, id, text }
      )
    }
    await saveRow(first.id, '项目一的待办')
    await drawer.getByRole('button', { name: '项目一的待办', exact: true }).waitFor()
    await close.click()
    const secondDirectory = join(first.directory, 'second-project')
    await mkdir(secondDirectory)
    await app.evaluate((_electron, directory) => {
      process.env.CLEANCODE_TEST_PROJECT_DIRECTORY = directory
    }, secondDirectory)
    await add.click()
    await page.getByRole('button', { name: 'second-project', exact: true }).waitFor()
    const secondId = await page.evaluate(
      async () =>
        (await window.cleancode!.listWorkbenches()).find((entry) => entry.isCurrentProject)!.project
          .id
    )
    expect(secondId).not.toBe(first.id)
    await open.click()
    await saveRow(secondId, '项目二的待办')
    await drawer.getByRole('button', { name: '项目二的待办', exact: true }).waitFor()
    expect(await drawer.getByRole('button', { name: '项目一的待办', exact: true }).count()).toBe(0)
    await saveRow(first.id, '项目一已更新')
    expect(
      await drawer.getByRole('button', { name: '项目二的待办', exact: true }).isVisible()
    ).toBe(true)
    await close.click()
    const firstCard = page.locator(`[data-project-card-id="${first.id}"]`)
    const toggle = firstCard.getByRole('button', { name: first.name, exact: true })
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
    const workspace = firstCard
      .locator('.workspace-row__select, .default-branch-selector__select')
      .first()
    await workspace.click()
    await firstCard.locator('button[aria-current="page"]').waitFor()
    await open.click()
    await drawer.getByRole('button', { name: '项目一已更新', exact: true }).waitFor()
    expect(await drawer.getByRole('button', { name: '项目二的待办', exact: true }).count()).toBe(0)
  },
  electronScenarioTimeoutMs
)

it(
  'opens to the right of the canvas with files closed and releases the space after closing',
  async () => {
    const { app, page } = await startProjectTodoScenario()
    await setElectronContentSize(app, { width: 1440, height: 820 })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const opener = page.locator('.todo-opener')
    const canvas = page.locator('.react-flow').first()
    const viewport = page.locator('.react-flow__viewport').first()
    const before = (await canvas.boundingBox())!
    const camera = await viewport.evaluate((el) => getComputedStyle(el).transform)
    const navigation = page.locator('.canvas-minimap__navigation-row')
    const openerBefore = (await opener.boundingBox())!
    const shellOverflow = () =>
      page.locator('.app-shell').evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(await shellOverflow()).toBe(0)
    expect(openerBefore.y).toBe((await navigation.boundingBox())!.y)
    expect(openerBefore.height).toBe((await navigation.boundingBox())!.height)

    const textureChanges = await page
      .locator('.canvas-statusbar-glass feImage')
      .evaluateHandle((el) => {
        let changes = 0
        const observer = new MutationObserver((records) => {
          changes += records.length
        })
        observer.observe(el, { attributeFilter: ['href'] })
        return () => {
          observer.disconnect()
          return changes
        }
      })

    const opening = await traceTodoDrawer(opener, true)
    const drawer = page.getByRole('complementary', { name: '待办清单' })
    const canvasOpen = (await canvas.boundingBox())!
    const panel = (await drawer.boundingBox())!
    expect(panel.x).toBe(canvasOpen.x + canvasOpen.width)
    expect(panel.width).toBe(428)
    expect(canvasOpen.width + panel.width).toBe(before.width)
    expect(await page.locator('#workspace-files-panel').count()).toBe(0)
    expect(opening.coveredCanvas).toBe(false)
    expect(opening.movingFrames.at(-1)!.exposed).toBeGreaterThan(opening.movingFrames[0]!.exposed)
    expect(await viewport.evaluate((el) => getComputedStyle(el).transform)).toBe(camera)
    const close = drawer.getByRole('button', { name: '收起待办清单' })
    expect(await close.evaluate((el) => document.activeElement === el)).toBe(true)
    for (const control of await page
      .locator(
        '.app-shell__statusbar .block-template-library-trigger, .canvas-minimap__navigation-row button, .todo-opener'
      )
      .all()) {
      await control.click({ trial: true })
      expect((await control.boundingBox())!.x).toBeLessThan(panel.x)
    }
    const closing = await traceTodoDrawer(close, false)
    expect(closing.coveredCanvas).toBe(false)
    expect(closing.movingFrames.at(-1)!.exposed).toBeLessThan(closing.movingFrames[0]!.exposed)
    const fullRight = before.x + before.width
    const openerInset = fullRight - (openerBefore.x + openerBefore.width)
    for (const frame of [...opening.movingFrames, ...closing.movingFrames]) {
      expect(frame.canvasRight + frame.exposed).toBeCloseTo(fullRight, 0)
      expect(frame.canvasRight - frame.openerRight).toBeCloseTo(openerInset, 0)
    }
    expect(await canvas.boundingBox()).toEqual(before)
    expect(await shellOverflow()).toBe(0)
    const textureReplacements = await textureChanges.evaluate((finish) => finish())
    await textureChanges.dispose()
    expect(textureReplacements).toBeLessThanOrEqual(2)
    expect(await opener.boundingBox()).toEqual(openerBefore)
    expect(await opener.evaluate((el) => document.activeElement === el)).toBe(true)
    expect(await viewport.evaluate((el) => getComputedStyle(el).transform)).toBe(camera)
    await opener.click()
    await page.locator('#project-todo-drawer[data-surface-motion-state="open"]').waitFor()
    await canvas.click({ position: { x: before.width / 4, y: before.height / 2 } })
    await drawer.waitFor({ state: 'detached' })
  },
  electronScenarioTimeoutMs
)

it(
  'keeps all five bound shortcuts and the arrangement button inside the narrow canvas',
  async () => {
    const { app, page } = await startProjectTodoScenario()
    await setElectronContentSize(app, { width: 960, height: 720 })
    await page.evaluate(async () => {
      const api = window.cleancode!
      const [entry] = await api.listWorkbenches()
      const scope = {
        projectDirectory: entry!.project.directory,
        workspaceId: entry!.graph.workspaceId
      }
      for (const number of [1, 2, 3, 4, 5] as const) {
        const name = 'Slot ' + number
        const graph = await api.createTerminalBlock({
          ...scope,
          name,
          description: '',
          position: { x: 120 * number, y: 100 }
        })
        const block = graph.blocks.find((item) => item.name === name)!
        await api.bindQuickExecutionSlot({
          ...scope,
          number,
          target: { type: 'terminal', terminalBlockId: block.id }
        })
      }
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    const bar = page.locator('[data-quick-execution-bar]')
    await bar.locator('[data-quick-execution-slot="5"]').waitFor()
    await page.locator('.todo-opener').click()
    const drawer = page.locator('#project-todo-drawer[data-surface-motion-state="open"]')
    await drawer.waitFor()
    async function expectShortcutsExposed() {
      const seam = (await drawer.boundingBox())!.x
      const favorites = page.getByRole('button', { name: '收藏模板', exact: true })
      const star = (await favorites.boundingBox())!
      const dock = (await bar.boundingBox())!
      expect(dock.x + dock.width).toBeLessThanOrEqual(star.x)
      expect(star.x + star.width).toBeLessThanOrEqual(seam)
      await favorites.click({ trial: true })
      const buttons = bar.getByRole('button')
      expect(await buttons.count()).toBe(6)
      for (const button of await buttons.all()) {
        const box = (await button.boundingBox())!
        expect(box.x + box.width).toBeLessThanOrEqual(seam)
        await button.click({ trial: true })
      }
    }
    await page.mouse.move(10, 100)
    await page.screenshot({
      path: 'test-results/todo-review-fixes/narrow-shortcuts.png',
      scale: 'css'
    })
    await expectShortcutsExposed()
    await bar.locator('.quick-execution__add').click()
    await bar
      .getByRole('dialog', { name: '选择要绑定的画布对象' })
      .getByRole('button', { name: '整理快捷位' })
      .click()
    await bar.locator('.quick-execution__done').click()
    await page.getByRole('button', { name: '文件', exact: true }).click()
    const files = page.locator('#workspace-files-panel')
    await files.waitFor()
    await page.mouse.move(10, 100)
    await page.screenshot({
      path: 'test-results/todo-review-fixes/narrow-with-files.png',
      scale: 'css'
    })
    await expectShortcutsExposed()
    await files.getByRole('button', { name: '收起文件侧栏' }).click()
    await files.waitFor({ state: 'detached' })
    await setElectronContentSize(app, { width: 1440, height: 820 })
    await page.waitForFunction(
      () => document.getElementById('project-todo-drawer')?.getBoundingClientRect().width === 428
    )
  },
  electronScenarioTimeoutMs
)

it.each([false, true])(
  'keeps favorites accessible beside the open to-do drawer and restores focus (files open: %s)',
  async (filesOpen) => {
    const { page } = await startProjectTodoScenario()
    if (filesOpen) await page.getByRole('button', { name: '文件', exact: true }).click()
    await page.locator('.todo-opener').click()
    const add = page
      .locator('#project-todo-drawer[data-surface-motion-state="open"]')
      .getByRole('button', { name: '记一条' })
    const favorites = page.getByRole('button', { name: '收藏模板', exact: true })
    await favorites.click()
    const library = page.getByRole('dialog', { name: '收藏模板' })
    await library.locator('input:focus').waitFor()
    await page.locator('#block-template-library-dialog[data-surface-motion-state="open"]').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('#block-template-library-dialog').waitFor({ state: 'detached' })
    expect(await favorites.evaluate((el) => el === document.activeElement)).toBe(true)
    await add.click()
    await page.getByRole('textbox', { name: '待办内容' }).waitFor()
  },
  electronScenarioTimeoutMs
)

it(
  'keeps a new terminal inside the exposed canvas at maximum drawer width in a narrow window',
  async () => {
    const { app, page } = await startProjectTodoScenario()
    await setElectronContentSize(app, { width: 1008, height: 681 })
    await page.getByRole('button', { name: '打开待办清单' }).click()
    const drawer = page.locator('#project-todo-drawer[data-surface-motion-state="open"]')
    await drawer.waitFor()
    const handle = drawer.getByRole('separator')
    const maxWidth = Number(await handle.getAttribute('aria-valuemax'))
    await handle.press('ArrowRight')
    expect((await drawer.boundingBox())!.width).toBeLessThan(maxWidth)
    const grip = (await handle.boundingBox())!
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(1, grip.y + grip.height / 2)
    await page.mouse.up()
    expect(Number(await handle.getAttribute('aria-valuenow'))).toBe(maxWidth)
    expect((await drawer.boundingBox())!.width).toBe(maxWidth)
    await handle.press('ArrowRight')
    expect.soft((await drawer.boundingBox())!.width).toBeCloseTo(maxWidth - 16, 0)
    await handle.press('ArrowLeft')
    expect((await drawer.boundingBox())!.width).toBe(maxWidth)
    const pane = page.locator('.react-flow__pane')
    await pane.click({ button: 'right', position: { x: 40, y: 150 } })
    await page.getByRole('menuitem', { name: /新建终端/ }).click()
    const selector = '.react-flow__node-terminal'
    await waitForCreatedWorkbenchNodeResult(page, selector)
    const node = (await page.locator(selector).boundingBox())!
    expect(node.x + node.width).toBeLessThanOrEqual((await drawer.boundingBox())!.x - 23)
    await page.screenshot({ path: 'test-results/project-todo-exposed-canvas.png' })
    const nodeControl = page.locator(selector).getByRole('button', { name: /折叠终端/ })
    expect(
      await nodeControl.evaluate((button) => {
        button.focus({ preventScroll: true })
        return button === document.activeElement
      })
    ).toBe(true)
  },
  electronScenarioTimeoutMs
)

it(
  'lets canvas gestures finish and keeps the viewport fixed throughout double-click dismissal',
  async () => {
    const { app, page } = await startProjectTodoScenario()
    await setElectronContentSize(app, { width: 1024, height: 720 })
    await selectBlankCanvasAction(page, '新建终端')
    const node = page.locator('.react-flow__node-terminal').first()
    const header = node.locator('.terminal-node__title strong')
    await header.waitFor()
    await page.getByRole('button', { name: '打开待办清单' }).click()
    await page.locator('#project-todo-drawer[data-surface-motion-state="open"]').waitFor()
    await page.getByRole('button', { name: '记一条' }).click()
    const title = page.getByRole('textbox', { name: '待办内容' })
    await title.fill('核对终端操作')
    const viewport = page.locator('.react-flow__viewport').first()
    const transform = () => viewport.evaluate((el) => getComputedStyle(el).transform)
    const beforePan = await transform()
    const panStart = await findVisibleBlankCanvasPoint(page)
    await page.mouse.move(panStart.x, panStart.y)
    await page.mouse.down()
    await page.mouse.move(panStart.x + 24, panStart.y + 10, { steps: 6 })
    await page.mouse.up()
    await pollUntilState({
      description: 'dragging the exposed canvas to pan the viewport',
      observe: transform,
      accept: (current) => current !== beforePan,
      timeoutMs: 5000
    })
    expect(await title.inputValue()).toBe('核对终端操作')
    await header.click({ trial: true })
    const box = (await header.boundingBox())!
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    const position = () => node.evaluate((el) => (el as HTMLElement).style.transform)
    const before = await position()
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 48, y + 32, { steps: 8 })
    await page.mouse.up()
    await pollUntilState({
      description: 'the dragged terminal to move away from its starting position',
      observe: position,
      accept: (current) => current !== before,
      timeoutMs: 5000
    })
    await header.click()
    await page.locator('.react-flow__node-terminal.selected').waitFor()
    expect(await title.inputValue()).toBe('核对终端操作')
    expect(await title.evaluate((el) => el === document.activeElement)).toBe(false)
    // Input activation happens after the title's camera transition settles.
    await node.locator('.xterm-helper-textarea:focus').waitFor({ state: 'attached' })
    const focused = await transform()
    expect(
      await viewport.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a)
    ).not.toBe(0.5)
    const blank = await findVisibleBlankCanvasPoint(page)
    await page.mouse.click(blank.x, blank.y)
    await page.locator('.react-flow__node-terminal.selected').waitFor({ state: 'detached' })
    expect(await title.inputValue()).toBe('核对终端操作')
    await page.mouse.click(blank.x, blank.y, { button: 'right' })
    await page.getByRole('menuitem', { name: /新建终端/ }).waitFor()
    await page.mouse.click(blank.x + 4, blank.y - 8)
    await page.getByRole('menuitem', { name: /新建终端/ }).waitFor({ state: 'hidden' })
    expect(await page.locator('.todo-opener').getAttribute('aria-expanded')).toBe('true')
    expect(await transform()).toBe(focused)
    await page.mouse.move(blank.x, blank.y)
    await page.mouse.wheel(0, -120)
    await page.mouse.click(blank.x, blank.y)
    expect(await page.locator('.todo-opener').getAttribute('aria-expanded')).toBe('true')
    const interrupted = await transform()
    const trace = await viewport.evaluateHandle((el) => {
      const transforms = new Set<string>()
      const observer = new MutationObserver(() => transforms.add(getComputedStyle(el).transform))
      observer.observe(el, { attributes: true, attributeFilter: ['style'] })
      return { transforms, observer }
    })
    await page.mouse.dblclick(blank.x, blank.y)
    await page.locator('#project-todo-drawer').waitFor({ state: 'detached' })
    const firstUnexpectedTransform = await trace.evaluate(({ transforms, observer }, before) => {
      observer.disconnect()
      return [...transforms].find((transform) => transform !== before)
    }, interrupted)
    await trace.dispose()
    expect(firstUnexpectedTransform).toBeUndefined()
    expect(await transform()).toBe(interrupted)
    await page.mouse.click(blank.x, blank.y)
    await page.waitForFunction(() => {
      const el = document.querySelector('.react-flow__viewport')!
      return new DOMMatrixReadOnly(getComputedStyle(el).transform).a === 0.5
    })
  },
  electronScenarioTimeoutMs
)
