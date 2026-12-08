// @vitest-environment node
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { workspaceFilePdf } from '../fixtures/workspaceFilePdf'
import { pollUntilState } from '../support/e2ePolling'
import { setElectronContentSize } from '../support/e2eWindow'
import {
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources
} from '../support/e2eWorkbench'

const source = 'export const greeting = "来自工作区"\n'

async function openWorkspaceFiles() {
  const resources: E2eScenarioResources = {}
  onTestFinished(({ task }) =>
    teardownE2eScenario({
      resources,
      taskFailed: task.result?.state === 'fail',
      taskName: task.name
    })
  )
  const workbench = await createE2eWorkbench('cleancode-workspace-files')
  resources.workbench = workbench
  const directory = join(workbench.projectDirectory, 'src')
  await mkdir(directory)
  await writeFile(join(directory, 'hello.ts'), source)
  const app = await launchApp(workbench)
  resources.electronApp = app
  const page = await app.firstWindow()
  resources.page = page
  await expectDesktopRuntime(page)
  await setElectronContentSize(app, { width: 1440, height: 800 })
  await page.getByRole('button', { name: '打开项目' }).click()
  const trigger = page.getByRole('button', { name: '文件', exact: true })
  await trigger.click()
  const files = page.getByRole('complementary', { name: '工作区文件' })
  return { app, page, trigger, files, directory }
}

it(
  'keeps an open file and its workspace listing in sync with external disk changes',
  async () => {
    const { files, directory, trigger } = await openWorkspaceFiles()
    expect(await files.getByRole('button', { name: '刷新文件' }).count()).toBe(0)
    await files.getByRole('searchbox').fill('hello')
    await files.getByRole('button', { name: 'src/hello.ts' }).click()
    const code = files.getByRole('tabpanel').locator('code')
    await code.locator('.hljs-keyword').first().waitFor()
    expect(await code.textContent()).toBe(source)
    await writeFile(join(directory, 'hello.ts'), 'export const edited = 1')
    await code.filter({ hasText: 'edited = 1' }).waitFor()
    await writeFile(join(directory, 'hello-again.ts'), 'export const latest = 2')
    await files.getByRole('button', { name: 'src/hello-again.ts', exact: true }).waitFor()
    await rename(join(directory, 'hello-again.ts'), join(directory, 'hello.ts'))
    await files
      .getByRole('button', { name: 'src/hello-again.ts', exact: true })
      .waitFor({ state: 'detached' })
    await code.filter({ hasText: 'latest = 2' }).waitFor()
    await rm(join(directory, 'hello.ts'))
    await files.getByRole('alert').waitFor()
    expect(await files.getByRole('tab', { selected: true }).getAttribute('title')).toBe(
      'src/hello.ts'
    )
    await writeFile(join(directory, 'hello.ts'), 'export const restored = 3')
    await code.filter({ hasText: 'restored = 3' }).waitFor()
    await files.getByRole('searchbox').fill('')
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await writeFile(join(directory, 'greeting.ts'), 'export const message = "你好"')
    await files.getByRole('button', { name: 'greeting.ts', exact: true }).waitFor()
    expect(
      await files.getByRole('button', { name: 'src', exact: true }).getAttribute('aria-expanded')
    ).toBe('true')
    await files.screenshot({ path: 'test-results/workspace-files-live/updated.png' })
    await files.getByRole('button', { name: '收起文件侧栏' }).click()
    await files.waitFor({ state: 'detached' })
    expect(await trigger.evaluate((button) => button === document.activeElement)).toBe(true)
  },
  electronScenarioTimeoutMs
)

function readFileLayout(page: Page) {
  return page.evaluate(() => {
    const element = (selector: string) => document.querySelector<HTMLElement>(selector)!
    const rect = (selector: string) => element(selector).getBoundingClientRect()
    const shell = rect('.app-shell')
    const files = rect('.workspace-files-panel')
    const sidebar = rect('.project-sidebar-column')
    const canvas = rect('.workbench-canvas__spatial-motion-surface')
    return {
      width: shell.width,
      height: shell.height,
      files: files.width,
      fileHeight: files.height,
      sidebar: sidebar.width,
      canvas: canvas.width,
      canvasLeft: canvas.left - shell.left,
      canvasInset: parseFloat(
        element('.app-shell__workspace').style.getPropertyValue('--cc-canvas-sidebar-inset')
      ),
      taskInset: parseFloat(getComputedStyle(element('.task-surface-host')).left),
      tree: rect('.workspace-files__browser').width,
      editor: rect('.workspace-files__preview').width,
      font: getComputedStyle(element('.workspace-file-editor__input')).fontSize,
      buttonHeight: rect('.project-sidebar-toggle').height
    }
  })
}

it.each(['reload', 'close', 'quit'] as const)(
  'saves a pending file before the window can %s',
  async (action) => {
    const { app, page, files, directory } = await openWorkspaceFiles()
    // Electron resolves the beforeunload veto itself. Playwright must not answer it a second time.
    page.on('dialog', (dialog) => expect(dialog.type()).toBe('beforeunload'))
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await files.getByRole('button', { name: 'hello.ts' }).click()
    await files.getByRole('textbox', { name: '编辑 src/hello.ts' }).fill('latest edit')
    const left = action === 'reload' ? page.waitForEvent('load') : page.waitForEvent('close')
    await app.evaluate(({ app, BrowserWindow }, intent) => {
      const win = BrowserWindow.getAllWindows()[0]!
      if (intent === 'quit') app.quit()
      else if (intent === 'close') win.close()
      else win.webContents.reload()
    }, action)
    await left
    expect(await readFile(join(directory, 'hello.ts'), 'utf8')).toBe('latest edit')
  },
  electronScenarioTimeoutMs
)

it(
  'keeps the original window and draft when an unload conflicts with a disk edit',
  async () => {
    const { app, page, files, directory } = await openWorkspaceFiles()
    page.on('dialog', (dialog) => expect(dialog.type()).toBe('beforeunload'))
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await files.getByRole('button', { name: 'hello.ts' }).click()
    const editor = files.getByRole('textbox', { name: '编辑 src/hello.ts' })
    await editor.fill('my draft')
    await writeFile(join(directory, 'hello.ts'), 'external edit')
    await files.getByRole('button', { name: '覆盖文件' }).waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
    await page.getByText('未保存的文件阻止了窗口关闭或刷新').waitFor()
    expect(await editor.inputValue()).toBe('my draft')
    expect(await readFile(join(directory, 'hello.ts'), 'utf8')).toBe('external edit')
    await files.getByRole('button', { name: '重新载入磁盘版本' }).click()
  },
  electronScenarioTimeoutMs
)

function waitForFileLayout(page: Page, fileRatio: number, treeVisible: boolean) {
  return pollUntilState({
    description: 'the file panel and canvas to fit beside the fixed 280 px project sidebar',
    observe: () => readFileLayout(page),
    accept: (layout) => {
      const near = (actual: number, expected: number) => Math.abs(actual - expected) <= 1
      return (
        near(
          layout.files,
          Math.min(layout.width * fileRatio, layout.width - layout.sidebar - 336)
        ) &&
        layout.sidebar === 280 &&
        near(layout.canvasLeft, layout.sidebar) &&
        near(layout.canvasInset, layout.sidebar) &&
        near(layout.taskInset, layout.sidebar) &&
        near(layout.canvas, layout.width - layout.sidebar - layout.files) &&
        near(layout.fileHeight, layout.height) &&
        near(layout.tree, treeVisible ? 250 : 0) &&
        near(layout.editor, layout.files - layout.tree - 1)
      )
    },
    timeoutMs: 5000
  })
}

it(
  'keeps project navigation fixed while scaling the default and dragged file split with the window',
  async () => {
    const { app, page, files, trigger } = await openWorkspaceFiles()
    await setElectronContentSize(app, { width: 1200, height: 800 })
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await files.getByRole('button', { name: 'hello.ts' }).click()
    const editor = files.getByRole('textbox', { name: '编辑 src/hello.ts' })
    await editor.waitFor()
    await files.locator('.hljs-keyword').first().waitFor()
    const initial = await waitForFileLayout(page, 0.4, true)
    await page.emulateMedia({ colorScheme: 'light' })
    await page.locator('html[data-theme="light"]').waitFor()
    await page.screenshot({
      path: 'test-results/workspace-files-proportions/default.png',
      animations: 'disabled'
    })
    const handle = files.getByRole('separator', { name: '调整文件侧栏宽度' })
    await handle.press('ArrowLeft')
    await handle.press('ArrowLeft')
    const custom = (initial.files + 32) / initial.width
    await waitForFileLayout(page, custom, true)
    await setElectronContentSize(app, { width: 1500, height: 1000 })
    await page.waitForFunction(() => window.innerWidth >= 1500 && window.innerHeight >= 1000)
    const large = await waitForFileLayout(page, custom, true)
    expect(large.font).toBe(initial.font)
    expect(large.buttonHeight).toBe(initial.buttonHeight)
    expect(await editor.inputValue()).toBe(source)
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html[data-theme="dark"]').waitFor()
    await page.screenshot({
      path: 'test-results/workspace-files-proportions/enlarged.png',
      animations: 'disabled'
    })
    await trigger.focus()
    await setElectronContentSize(app, { width: 960, height: 640 })
    // The existing 336 px canvas minimum temporarily limits the file split.
    const small = await waitForFileLayout(page, custom, false)
    expect(await trigger.evaluate((el) => document.activeElement === el)).toBe(true)
    expect(small.font).toBe(initial.font)
    expect(small.canvas).toBeGreaterThanOrEqual(336)
    await setElectronContentSize(app, { width: 1200, height: 800 })
    const restored = await waitForFileLayout(page, custom, true)
    expect(await trigger.evaluate((el) => document.activeElement === el)).toBe(true)
    expect(restored.files).toBe(initial.files + 32)
    await handle.dblclick()
    await waitForFileLayout(page, 0.4, true)
  },
  electronScenarioTimeoutMs
)

it.runIf(process.env.CLEANCODE_E2E_VISIBLE === '1')(
  'preserves the chosen split on native maximize and restore',
  async () => {
    const { app, page, files } = await openWorkspaceFiles()
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await files.getByRole('button', { name: 'hello.ts' }).click()
    await files.getByRole('textbox').waitFor()
    const initial = await waitForFileLayout(page, 0.4, true)
    await files.getByRole('separator', { name: '调整文件侧栏宽度' }).press('ArrowLeft')
    const custom = (initial.files + 16) / initial.width
    await waitForFileLayout(page, custom, true)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.maximize())
    const maximizedWidth = await pollUntilState({
      description: 'native window to maximize',
      observe: () =>
        app.evaluate(({ BrowserWindow }) => {
          const win = BrowserWindow.getAllWindows()[0]!
          return win.isMaximized() ? win.getContentSize()[0] : 0
        }),
      accept: (width) => width > 0,
      timeoutMs: 5000
    })
    await page.waitForFunction((width) => Math.abs(window.innerWidth - width) <= 1, maximizedWidth)
    const maximized = await waitForFileLayout(
      page,
      custom,
      Math.round(maximizedWidth * custom) - 1 >= 448
    )
    expect(maximized.font).toBe(initial.font)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.unmaximize())
    await page.waitForFunction((width) => Math.abs(window.innerWidth - width) <= 1, initial.width)
    const restored = await waitForFileLayout(page, custom, true)
    expect(restored.files).toBe(initial.files + 16)
  },
  electronScenarioTimeoutMs
)

it(
  'resizes the file panel against the canvas and keeps the current preview across widths',
  async () => {
    const { app, page, files } = await openWorkspaceFiles()
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await files.getByRole('button', { name: 'hello.ts' }).click()
    const preview = files.getByRole('tabpanel')
    await preview.locator('.hljs-keyword').first().waitFor()
    const handle = files.getByRole('separator', { name: '调整文件侧栏宽度' })
    await handle.waitFor()
    const panelWidth = () => files.evaluate((el) => el.getBoundingClientRect().width)
    const treeHandle = files.getByRole('separator', { name: '调整文件树宽度' })
    for (let step = 0; step < 3; step++) await treeHandle.press('ArrowLeft')
    const initial = await pollUntilState({
      description: 'the file tree to reflect three keyboard steps from its default width',
      observe: () => readFileLayout(page),
      accept: (layout) => layout.tree === 250 + 3 * 16,
      timeoutMs: 5000
    })
    async function dragToWidth(width: number, expectedWidth = width) {
      const grip = (await handle.boundingBox())!
      const x = grip.x + grip.width / 2
      const y = grip.y + grip.height / 2
      const delta = (await panelWidth()) - width
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + delta, y, { steps: 4 })
      await page.mouse.up()
      const contentWidth = expectedWidth - 1
      const expectedTree =
        contentWidth >= 448 ? Math.min(initial.tree, Math.floor(contentWidth * 0.6)) : 0
      return pollUntilState({
        description: `the file panel to reach ${expectedWidth} px with a ${expectedTree} px tree`,
        observe: () => readFileLayout(page),
        accept: (layout) => layout.files === expectedWidth && layout.tree === expectedTree,
        timeoutMs: 5000
      })
    }

    const editorOnly = await dragToWidth(initial.files + 32)
    expect(editorOnly.tree).toBe(initial.tree)
    expect(editorOnly.editor).toBe(initial.editor + 32)
    const shared = await dragToWidth(initial.files - 112)
    expect(shared.tree).toBe(Math.floor((shared.files - 1) * 0.6))
    expect(shared.tree).toBeLessThan(initial.tree)
    expect(shared.editor).toBeLessThan(initial.editor)
    expect(shared.editor + shared.tree).toBe(initial.editor + initial.tree - 112)
    expect((await dragToWidth(initial.files)).tree).toBe(initial.tree)

    const maximum = Number(await handle.getAttribute('aria-valuemax'))
    expect((await dragToWidth(maximum + 36, maximum)).tree).toBe(initial.tree)
    const wide = (await files.boundingBox())!
    const navigation = (await page.locator('.project-sidebar-column').boundingBox())!
    const settings = (await page.locator('.app-shell__settings').boundingBox())!
    expect(wide.x - navigation.x - navigation.width).toBeGreaterThanOrEqual(336)
    expect(settings.x + settings.width).toBeLessThan(wide.x)
    await files.getByRole('searchbox').waitFor()
    await page.emulateMedia({ colorScheme: 'light' })
    await page.locator('html[data-theme="light"]').waitFor()
    await handle.hover()
    await page.screenshot({ path: 'test-results/workspace-files-resize/wide.png' })

    await page.getByRole('button', { name: '收起侧边栏', exact: true }).click()
    await page.waitForFunction((previous) => {
      const separator = document.querySelector('.workspace-files-panel [role="separator"]')
      return Number(separator?.getAttribute('aria-valuemax')) > previous
    }, maximum)
    expect((await dragToWidth(maximum + 64)).tree).toBe(initial.tree)
    await page.getByRole('button', { name: '展开侧边栏', exact: true }).click()
    await page.waitForFunction(
      (width) =>
        document.querySelector('.workspace-files-panel')?.getBoundingClientRect().width === width,
      maximum
    )

    const minimum = Number(await handle.getAttribute('aria-valuemin'))
    await dragToWidth(minimum - 24, minimum)
    await dragToWidth(420)
    await files.getByRole('searchbox').waitFor({ state: 'hidden' })
    expect(await panelWidth()).toBe(420)
    expect(await preview.locator('code').textContent()).toBe(source)
    await handle.press('ArrowRight')
    expect(await panelWidth()).toBe(404)

    await setElectronContentSize(app, { width: 960, height: 720 })
    await page.waitForFunction(() => {
      const panel = document.querySelector('.workspace-files-panel')!
      return panel.getBoundingClientRect().width < 404
    })
    await setElectronContentSize(app, { width: 1440, height: 800 })
    await page.waitForFunction(
      () => document.querySelector('.workspace-files-panel')!.getBoundingClientRect().width === 404
    )
    await handle.dblclick()
    await files.getByRole('searchbox').waitFor()
    expect(await files.getByRole('tab', { selected: true }).getAttribute('title')).toBe(
      'src/hello.ts'
    )

    await files.getByRole('searchbox').focus()
    await page.keyboard.press('Shift+Tab')
    expect(await treeHandle.evaluate((el) => el === document.activeElement)).toBe(true)
    await dragToWidth(420)
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'tabpanel')
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html[data-theme="dark"]').waitFor()
    await page.getByRole('button', { name: '语言', exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'English' }).click()
    await page.locator('#language-settings-menu').waitFor({ state: 'hidden' })
    await page.getByRole('separator', { name: 'Resize file sidebar' }).press('ArrowRight')
    await page.getByRole('tabpanel').locator('code').waitFor()
    await page.screenshot({ path: 'test-results/workspace-files-resize/narrow.png' })
  },
  electronScenarioTimeoutMs
)

it(
  'edits a real file, saves on idle and by shortcut, and resolves external changes in the editor',
  async () => {
    const { page, files, directory } = await openWorkspaceFiles()
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await files.getByRole('button', { name: 'hello.ts' }).click()
    const editor = files.getByRole('textbox', { name: '编辑 src/hello.ts' })
    const path = join(directory, 'hello.ts')
    const onDisk = () => readFile(path, 'utf8')
    const waitForSave = (text: string, timeoutMs: number) =>
      pollUntilState({
        observe: onDisk,
        accept: (contents) => contents === text,
        description: 'the file sidebar draft to reach disk',
        timeoutMs
      })
    await editor.fill('export const 语言 = "自动保存"\n')
    expect(await onDisk()).toBe(source)
    await waitForSave('export const 语言 = "自动保存"\n', 6500)
    for (const modifier of ['Meta', 'Control']) {
      const text = 'export const shortcut = "' + modifier + '"\n'
      await editor.fill(text)
      await editor.press(modifier + '+s')
      await waitForSave(text, 2000)
    }
    await page.emulateMedia({ colorScheme: 'light' })
    await page.locator('html[data-theme="light"]').waitFor()
    const draft = 'export const 草稿 = "保留我的修改"\n'
    await editor.fill(draft)
    const external = 'export const external = true\n'
    await writeFile(path, external)
    await files.getByRole('alert').waitFor()
    expect(await editor.inputValue()).toBe(draft)
    await editor.press('Control+s')
    expect(await onDisk()).toBe(external)
    await files.screenshot({ path: 'test-results/workspace-file-editor/conflict-light.png' })
    await files.getByRole('button', { name: '重新载入磁盘版本' }).click()
    await page.waitForFunction(
      (text) =>
        document.querySelector<HTMLTextAreaElement>('textarea.workspace-file-editor__input')
          ?.value === text,
      external
    )
    await editor.fill(draft)
    await writeFile(path, 'another external change')
    await files.getByRole('button', { name: '覆盖文件' }).click()
    await waitForSave(draft, 2000)
    await files.getByRole('alert').waitFor({ state: 'detached' })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html[data-theme="dark"]').waitFor()
    await editor.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await page.keyboard.insertText('// 继续输入')
    expect(await editor.inputValue()).toBe(draft + '// 继续输入')
    await files.screenshot({ path: 'test-results/workspace-file-editor/editing-dark.png' })
    await files.getByRole('button', { name: '收起文件侧栏' }).click()
    await files.waitFor({ state: 'detached' })
    expect(await onDisk()).toBe(draft + '// 继续输入')
  },
  electronScenarioTimeoutMs
)

it(
  'distinguishes fields from types in the file editor in light and dark mode',
  async () => {
    const { page, files, directory } = await openWorkspaceFiles()
    const initial = `export interface Scope {
  readonly blockId: string | null
}
// agent
export const label = 'agent'
export const count = 42
export const ready = true
`
    await writeFile(join(directory, 'hello.ts'), initial)
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await files.getByRole('button', { name: 'hello.ts' }).click()
    const editor = files.getByRole('textbox', { name: '编辑 src/hello.ts' })
    const code = files.getByRole('tabpanel').locator('code')
    for (const theme of ['light', 'dark'] as const) {
      const field = theme === 'light' ? 'blockId' : 'sessionId'
      if (theme === 'dark') await editor.fill(initial.replace('blockId', field))
      await page.emulateMedia({ colorScheme: theme })
      await page.locator(`html[data-theme="${theme}"]`).waitFor()
      await code.getByText(field, { exact: true }).waitFor()
      const color = (light: string, dark: string) => (theme === 'light' ? light : dark)
      const neutral = color('rgb(102, 102, 102)', 'rgb(153, 153, 153)')
      const orange = color('rgb(189, 88, 0)', 'rgb(250, 153, 76)')
      const blue = color('rgb(0, 113, 234)', 'rgb(109, 203, 244)')
      const expected = {
        readonly: color('rgb(213, 53, 56)', 'rgb(246, 117, 118)'),
        [field]: orange,
        ':': neutral,
        string: color('rgb(117, 30, 217)', 'rgb(176, 109, 255)'),
        null: orange,
        '// agent': neutral,
        "'agent'": color('rgb(0, 136, 9)', 'rgb(133, 223, 123)'),
        '42': blue,
        true: blue
      }
      const colors = await code.evaluate((element, words) => {
        const found: Record<string, string> = {}
        const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
        for (let node = text.nextNode(); node; node = text.nextNode()) {
          const word = node.textContent?.trim()
          if (word && words.includes(word))
            found[word] = getComputedStyle(node.parentElement!).color
        }
        return found
      }, Object.keys(expected))
      expect(colors).toEqual(expected)
      expect(await code.textContent()).toBe(await editor.inputValue())
    }
  },
  electronScenarioTimeoutMs
)

it(
  'renders documents, linked workspace images and both pages of a local PDF',
  async () => {
    const { app, page, files, directory } = await openWorkspaceFiles()
    await setElectronContentSize(app, { width: 1680, height: 900 })
    await writeFile(
      join(directory, 'guide.md'),
      '# 发布指南\n\n工作区中的文档可以在侧栏直接阅读。\n\n| 文件 | 用途 |\n| --- | --- |\n| logo.png | 项目标志 |\n| manual.pdf | 两页说明 |\n\n[阅读 PDF](./manual.pdf)\n\n![项目标志](./logo.png)'
    )
    await writeFile(
      join(directory, 'logo.png'),
      await readFile('public/app-icons/signature-cl.png')
    )
    await writeFile(join(directory, 'manual.pdf'), workspaceFilePdf())
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="24"><rect width="48" height="24" fill="teal"/></svg>'
    await writeFile(join(directory, 'art.svg'), svg)
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await files.getByRole('button', { name: 'guide.md', exact: true }).click()
    await files.getByRole('heading', { name: '发布指南' }).waitFor()
    const image = files.getByRole('img', { name: '项目标志' })
    await pollUntilState({
      description: 'the linked image to decode from the workspace',
      observe: () => image.evaluate((node) => (node as HTMLImageElement).naturalWidth),
      accept: (width) => width > 0,
      timeoutMs: 5000
    })
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme })
      await page.locator('html[data-theme="' + theme + '"]').waitFor()
      await files.screenshot({
        path: 'test-results/workspace-file-previews/markdown-' + theme + '.png'
      })
    }
    await files.getByRole('button', { name: '源码', exact: true }).click()
    expect(await files.getByRole('textbox', { name: '编辑 src/guide.md' }).inputValue()).toContain(
      '# 发布指南'
    )
    await files.getByRole('button', { name: '预览', exact: true }).click()
    await files.getByRole('link', { name: '阅读 PDF' }).click()
    const frame = files.locator('iframe[title="src/manual.pdf"]')
    await frame.waitFor()
    const rect = (await frame.boundingBox())!
    const bounds = {
      x: Math.ceil(rect.x),
      y: Math.ceil(rect.y),
      width: Math.floor(rect.width),
      height: Math.floor(rect.height)
    }
    async function seesPage(color: 'red' | 'blue') {
      await pollUntilState({
        description: 'the native PDF viewer to paint its ' + color + ' page',
        observe: () =>
          app.evaluate(
            async ({ BrowserWindow }, { bounds, color }) => {
              const bitmap = (
                await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(bounds)
              ).toBitmap()
              let matches = 0
              for (let offset = 0; offset < bitmap.length; offset += 32) {
                const [blue, green, red] = bitmap.subarray(offset, offset + 3)
                if (
                  color === 'red'
                    ? red > 175 && green < 80 && blue < 80
                    : blue > 175 && green < 125 && red < 65
                )
                  matches++
              }
              return matches
            },
            { bounds, color }
          ),
        accept: (count) => count > 450,
        timeoutMs: 10000
      })
    }
    await seesPage('red')
    await page.mouse.move(rect.x + rect.width * 0.65, rect.y + rect.height / 2)
    await page.mouse.wheel(0, rect.height)
    await seesPage('blue')
    await files.screenshot({ path: 'test-results/workspace-file-previews/pdf-page-2.png' })
    await files.getByRole('button', { name: 'logo.png', exact: true }).click()
    const artwork = files.getByRole('img', { name: 'src/logo.png' })
    await pollUntilState({
      description: 'the PNG to decode in its own tab',
      observe: () => artwork.evaluate((node) => (node as HTMLImageElement).naturalWidth),
      accept: (width) => width > 2,
      timeoutMs: 5000
    })
    await files.screenshot({ path: 'test-results/workspace-file-previews/image.png' })
    const replacement = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 2
      canvas.height = 1
      return canvas.toDataURL('image/png').split(',')[1]!
    })
    await writeFile(join(directory, 'logo.png'), Buffer.from(replacement, 'base64'))
    await pollUntilState({
      description: 'the replaced PNG to repaint without reopening',
      observe: () => artwork.evaluate((node) => (node as HTMLImageElement).naturalWidth),
      accept: (width) => width === 2,
      timeoutMs: 5000
    })
    await files.getByRole('button', { name: 'art.svg', exact: true }).click()
    const vector = files.getByRole('img', { name: 'src/art.svg' })
    await pollUntilState({
      description: 'the SVG to decode as an image',
      observe: () => vector.evaluate((node) => (node as HTMLImageElement).naturalWidth),
      accept: (width) => width === 48,
      timeoutMs: 5000
    })
    await files.getByRole('button', { name: '源码', exact: true }).click()
    expect(await files.getByRole('textbox', { name: '编辑 src/art.svg' }).inputValue()).toBe(svg)
  },
  electronScenarioTimeoutMs
)

it(
  'places edits at the clicked character after scrolling and wrapping long lines',
  async () => {
    const { page, files, directory } = await openWorkspaceFiles()
    const path = join(directory, 'lines.txt')
    await writeFile(path, '')
    await files.getByRole('button', { name: 'src', exact: true }).click()
    await files.getByRole('button', { name: 'lines.txt' }).click()
    const editor = files.getByRole('textbox', { name: '编辑 src/lines.txt' })
    const marker = 'target'
    for (const count of [40, 10010]) {
      const line = 'abcdefgh '.repeat(14) + marker
      const text = 'one line\n'.repeat(count) + line
      await writeFile(path, text)
      await page.waitForFunction(
        (value) =>
          document.querySelector<HTMLTextAreaElement>('.workspace-file-editor__input')?.value ===
          value,
        text
      )
      const content = files
        .getByRole('tabpanel')
        .locator(count > 2000 ? '.workspace-file-code__source code' : '.workspace-file-line__text')
        .last()
      const point = await content.evaluate((element, word) => {
        const node = element.firstChild!
        const start = node.textContent!.lastIndexOf(word)
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, start + 1)
        const scroll = element.closest('.workspace-file-editor__scroll')!
        const before = range.getBoundingClientRect()
        const view = scroll.getBoundingClientRect()
        scroll.scrollTop += before.top - view.top - view.height / 2
        scroll.scrollLeft += Math.max(0, before.right - view.right + 40)
        const rect = range.getBoundingClientRect()
        return { x: rect.left + 1, y: rect.top + rect.height / 2 }
      }, marker)
      await page.mouse.click(point.x, point.y)
      await page.keyboard.insertText('!')
      expect(await editor.inputValue()).toBe(text.replace(marker, '!' + marker))
      await editor.press('Shift+ArrowLeft')
      const selection = await editor.evaluate((input: HTMLTextAreaElement) => ({
        text: input.value.slice(input.selectionStart, input.selectionEnd),
        color: getComputedStyle(input, '::selection').color,
        foreground: getComputedStyle(input.closest('aside')!).color
      }))
      expect(selection.text).toBe('!')
      expect(selection.color).toBe(selection.foreground)
      await editor.press('Control+s')
      await pollUntilState({
        observe: () => readFile(path, 'utf8'),
        accept: (value) => value.endsWith('!target'),
        description: 'the edit at the clicked source location to reach disk',
        timeoutMs: 2000
      })
    }
  },
  electronScenarioTimeoutMs
)
