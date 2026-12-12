// @vitest-environment node
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runGit } from '../../src/contexts/project/infrastructure/filesystem/GitProcess'
import {
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources
} from '../support/e2eWorkbench'
import { setElectronContentSize } from '../support/e2eWindow'
import { pollUntilState } from '../support/e2ePolling'

it(
  'opens the live change tree and the merge graph from the workspace file toolbar',
  async () => {
    const resources: E2eScenarioResources = {}
    onTestFinished(({ task }) =>
      teardownE2eScenario({
        resources,
        taskFailed: task.result?.state === 'fail',
        taskName: task.name
      })
    )
    const workbench = await createE2eWorkbench('cleancode-git-review')
    resources.workbench = workbench
    const root = workbench.projectDirectory
    const git = (...args: string[]) =>
      runGit(root, [
        '-c',
        'user.name=Review',
        '-c',
        'user.email=review@example.invalid',
        '-c',
        'commit.gpgsign=false',
        ...args
      ])
    await git('init', '-b', 'main')
    await mkdir(join(root, 'src', 'editor'), { recursive: true })
    const path = 'src/editor/preview.ts'
    const file = join(root, path)
    const previewSource = (value: string) =>
      [
        '// Editor settings',
        'export const supportedColumns = [',
        ...Array.from({ length: 640 }, (_, index) => '  ' + (index + 1) + ','),
        '] as const',
        '',
        'export const editorDefaults = {',
        "  fontFamily: 'monospace',",
        '  fontSize: 14,',
        "  wordWrap: 'on',",
        '} as const',
        '',
        'export const preview = ' + value,
        'export const tabSize = 2',
        '',
        'export function columnWidth(column: number) {',
        '  return supportedColumns[column] ?? tabSize',
        '}',
        '',
        '// End of editor settings',
        ''
      ].join('\n')
    await writeFile(file, previewSource('false'))
    await git('add', '.')
    await git('commit', '-m', '创建编辑器')
    await git('checkout', '-b', 'preview')
    await writeFile(file, previewSource('true'))
    await git('commit', '-am', '添加文件预览')
    await git('checkout', 'main')
    await writeFile(join(root, 'README.md'), '# Editor\n')
    await git('add', '.')
    await git('commit', '-m', '补充使用说明')
    await git('merge', '--no-ff', 'preview', '-m', '合并文件预览')

    const app = await launchApp(workbench)
    resources.electronApp = app
    const page = await app.firstWindow()
    resources.page = page
    await expectDesktopRuntime(page)
    await setElectronContentSize(app, { width: 1960, height: 720 })
    await page.getByRole('button', { name: '打开项目' }).click()
    await page.getByRole('button', { name: '文件', exact: true }).click()
    const panel = page.getByRole('complementary', { name: '工作区文件' })
    const sourceControl = panel.getByRole('button', { name: '源代码管理' })
    const fileList = panel.getByRole('button', { name: '文件列表' })
    await fileList.press('Enter')
    await panel.getByRole('searchbox').waitFor({ state: 'hidden' })
    expect(await fileList.evaluate((button) => document.activeElement === button)).toBe(true)
    await fileList.press('Space')
    await panel.getByRole('searchbox').waitFor()
    const fileBrowser = panel.getByRole('navigation', { name: '文件列表' })
    const src = fileBrowser.getByRole('button', { name: 'src', expanded: false })
    await src.waitFor()
    expect((await src.boundingBox())!.height).toBe(22)
    await src.press('Enter')
    const compactPath = fileBrowser.getByRole('button', { name: 'src / editor', expanded: true })
    await compactPath.waitFor()
    const fileRow = fileBrowser.getByTitle(path, { exact: true })
    await fileRow.waitFor()
    const [folderBox, fileBox] = await Promise.all([
      compactPath.boundingBox(),
      fileRow.boundingBox()
    ])
    expect(fileBox!.height).toBe(folderBox!.height)
    expect(fileBox!.x - folderBox!.x).toBe(8)
    await fileBrowser
      .getByRole('list')
      .first()
      .screenshot({ path: 'test-results/workspace-git/compact-file-tree.png' })
    await compactPath.press('ArrowLeft')
    await panel.getByRole('button', { name: '切换为列表' }).press('Enter')
    await fileBrowser.getByTitle(path, { exact: true }).waitFor()
    await panel.screenshot({ path: 'test-results/workspace-git/workspace-files-list.png' })
    await fileBrowser.getByTitle(path, { exact: true }).click()
    const fileTab = panel.getByRole('tab', { name: path, exact: true })
    await fileTab.waitFor()
    await panel.getByRole('button', { name: '切换为目录树' }).press('Enter')
    await fileBrowser.getByRole('button', { name: 'src / editor', expanded: false }).waitFor()
    await sourceControl.click()
    await panel.getByText('没有更改').waitFor()
    const cleanButton = await sourceControl.boundingBox()
    const history = panel.getByRole('region', { name: '提交历史' })
    const historyToggle = history.getByRole('button', { name: '提交历史' })
    const gitSidebar = panel.locator('.workspace-git')
    const sidebarBox = (await gitSidebar.boundingBox())!
    const defaultHeight = (await history.boundingBox())!.height
    expect(Math.abs(defaultHeight - sidebarBox.height / 2)).toBeLessThanOrEqual(1)
    const separator = panel.getByRole('separator', { name: '调整提交历史高度' })
    const divider = (await separator.boundingBox())!
    const dragX = divider.x + divider.width / 2
    const dragY = divider.y + divider.height / 2
    await history.getByRole('button', { name: /创建编辑器/ }).waitFor()
    const commitList = history.locator('.workspace-git__commits')
    await page.mouse.move(dragX, dragY)
    await page.mouse.down()
    await page.mouse.move(dragX, dragY + defaultHeight - 75)
    await pollUntilState({
      description: 'the shortened history viewport to scroll its commits',
      observe: () => commitList.evaluate((list) => list.scrollHeight > list.clientHeight),
      accept: Boolean,
      timeoutMs: 5000
    })
    await page.mouse.move(dragX, dragY - 80)
    await page.mouse.up()
    const resizedHeight = await pollUntilState({
      description: 'the enlarged history viewport to follow the divider',
      observe: async () => (await history.boundingBox())!.height,
      accept: (height) => Math.abs(height - defaultHeight - 80) <= 1,
      timeoutMs: 5000
    })
    expect(await commitList.evaluate((list) => list.scrollHeight <= list.clientHeight)).toBe(true)
    await gitSidebar.screenshot({ path: 'test-results/workspace-git/history-resized.png' })
    const merge = history.getByRole('button', { name: /合并文件预览/ })
    await merge.press('Enter')
    const commitFile = history.getByTitle(path, { exact: true })
    await commitFile.waitFor()
    expect(await history.getByRole('button', { name: 'src / editor' }).count()).toBe(0)
    await history.getByRole('button', { name: '切换为目录树' }).click()
    await history.getByRole('button', { name: 'src / editor' }).waitFor()
    await history.getByRole('button', { name: '切换为列表' }).click()
    await history.getByTitle(path, { exact: true }).click()
    const diff = panel.getByRole('tabpanel', { name: new RegExp(path + ' 的差异') })
    await diff.getByText('export const preview = true', { exact: true }).waitFor()
    const rows = diff.locator('.workspace-git-diff__row')
    const addition = rows.filter({ hasText: 'true' })
    const deletion = rows.filter({ hasText: 'false' })
    const checkUnifiedLayout = async (removed: typeof deletion, added: typeof addition) => {
      const [contentWidth, oldLine, newLine] = await Promise.all([
        diff.evaluate((element) => element.clientWidth),
        removed.boundingBox(),
        added.boundingBox()
      ])
      expect(oldLine!.width).toBeCloseTo(contentWidth, 0)
      expect(newLine!.width).toBeCloseTo(contentWidth, 0)
      expect(newLine!.x).toBeCloseTo(oldLine!.x, 0)
      expect(newLine!.y).toBeCloseTo(oldLine!.y + oldLine!.height, 0)
      expect(
        await diff.getByText(/^(更改前|更改后|工作区更改|已暂存的更改|提交 [a-f0-9]+)$/).count()
      ).toBe(0)
      expect(await diff.getByText(/^@@/).count()).toBe(0)
    }
    await checkUnifiedLayout(deletion, addition)
    const previewBox = (await diff.boundingBox())!
    const changedLine = (await addition.boundingBox())!
    expect(changedLine.y).toBeGreaterThanOrEqual(previewBox.y)
    expect(changedLine.y + changedLine.height).toBeLessThanOrEqual(previewBox.y + previewBox.height)
    await diff.evaluate((element) => {
      element.scrollTop = 0
    })
    const firstLine = rows.filter({ hasText: '// Editor settings' })
    await firstLine.waitFor()
    expect((await firstLine.boundingBox())!.y).toBeCloseTo(previewBox.y, 0)
    await diff.evaluate((element) => {
      element.scrollTop = element.scrollHeight / 2
    })
    await diff.getByText('330,', { exact: true }).waitFor()
    await diff.evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })
    await rows.filter({ hasText: '// End of editor settings' }).waitFor()
    await addition.scrollIntoViewIfNeeded()
    const lineColors = (cell: typeof addition) =>
      cell.evaluate((element) => {
        const number = element.querySelector('.workspace-git-diff__number')!
        return [
          getComputedStyle(element).backgroundColor,
          getComputedStyle(number).backgroundColor,
          getComputedStyle(number).borderLeftColor
        ]
      })
    expect(await lineColors(addition)).toEqual([
      'rgb(230, 244, 231)',
      'rgb(237, 247, 237)',
      'rgb(6, 162, 64)'
    ])
    const removed = await lineColors(deletion)
    expect(new Set(removed).size).toBe(3)
    await addition.locator('.hljs-keyword').first().waitFor()
    expect(
      await addition
        .locator('.hljs-keyword')
        .first()
        .evaluate((node) => getComputedStyle(node).color)
    ).toBe('rgb(213, 53, 56)')
    await historyToggle.press('Space')
    await merge.waitFor({ state: 'hidden' })
    const headingHeight = (await historyToggle.boundingBox())!.height
    const folded = await pollUntilState({
      description: 'only the history heading to remain after the fold',
      observe: async () => (await history.boundingBox())!,
      accept: (box) => box.height <= headingHeight + 2,
      timeoutMs: 5000
    })
    expect(folded.y + folded.height).toBeCloseTo(sidebarBox.y + sidebarBox.height, 0)
    await gitSidebar.screenshot({ path: 'test-results/workspace-git/history-folded.png' })
    expect(await diff.isVisible()).toBe(true)
    await historyToggle.press('Enter')
    await history.getByTitle(path, { exact: true }).waitFor()
    await pollUntilState({
      description: 'history to return to the height chosen with the divider',
      observe: async () => (await history.boundingBox())!.height,
      accept: (height) => Math.abs(height - resizedHeight) < 0.5,
      timeoutMs: 5000
    })
    await merge.press('Space')
    await history.getByTitle(path, { exact: true }).waitFor({ state: 'hidden' })
    await merge.press('Enter')
    await history.getByTitle(path, { exact: true }).waitFor()
    const files = history.locator('.workspace-git__commit-files')
    await pollUntilState({
      description: 'all files of the merge commit to fit in the expanded row',
      observe: () =>
        files.evaluate((element) => ({
          visible: element.clientHeight,
          content: element.scrollHeight
        })),
      accept: ({ visible, content }) => visible > 0 && visible === content,
      timeoutMs: 5000
    })
    const graphContinuesAcrossFiles = await files.evaluate((element) => {
      const track = element
        .querySelector('svg.workspace-git__continuation')
        ?.getBoundingClientRect()
      const tree = element.getBoundingClientRect()
      return track && Math.abs(track.top - tree.top) < 1 && Math.abs(track.bottom - tree.bottom) < 1
    })
    expect(graphContinuesAcrossFiles).toBe(true)
    await fileList.click()
    expect(await diff.isVisible()).toBe(true)
    await fileTab.click()
    await panel.getByRole('textbox', { name: '编辑 ' + path }).waitFor()
    await writeFile(file, previewSource('"staged"'))
    await git('add', path)
    await writeFile(file, previewSource('"auto"'))
    await writeFile(join(root, 'notes.txt'), 'Review notes\n')
    const checkToolbar = async (label: string) => {
      const badge = sourceControl.getByText(label, { exact: true })
      await badge.waitFor()
      const [branch, glyph, count, files, fileGlyph, bounds] = await Promise.all([
        sourceControl.boundingBox(),
        sourceControl.locator('svg').boundingBox(),
        badge.boundingBox(),
        fileList.boundingBox(),
        fileList.locator('svg').boundingBox(),
        panel.boundingBox()
      ])
      expect(branch!.width).toBe(files!.width)
      expect(branch!.width).toBe(cleanButton!.width)
      expect(branch!.height).toBe(files!.height)
      expect(branch!.width).toBe(branch!.height)
      expect([glyph!.width, glyph!.height]).toEqual([fileGlyph!.width, fileGlyph!.height])
      expect(branch!.x + branch!.width).toBeLessThanOrEqual(files!.x)
      expect(files!.x + files!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width)
      expect(count!.x).toBeGreaterThanOrEqual(branch!.x)
      expect(count!.x + count!.width).toBeLessThanOrEqual(branch!.x + branch!.width)
      expect(count!.y + count!.height).toBeLessThanOrEqual(branch!.y + branch!.height)
      expect(count!.y).toBeGreaterThan(glyph!.y + glyph!.height / 2)
      expect(count!.y).toBeLessThan(glyph!.y + glyph!.height)
      expect(count!.x + count!.width / 2).toBeGreaterThan(glyph!.x + glyph!.width / 2)
      expect(count!.x).toBeLessThan(glyph!.x + glyph!.width)
      return {
        x: branch!.x - 4,
        y: branch!.y - 4,
        width: files!.x + files!.width - branch!.x + 8,
        height: branch!.height + 8
      }
    }
    await checkToolbar('2')
    const drafts = join(root, 'drafts')
    await mkdir(drafts)
    await Promise.all(
      Array.from({ length: 32 }, (_, index) => writeFile(join(drafts, index + '.txt'), 'draft\n'))
    )
    const toolbarClip = await checkToolbar('34')
    await panel.screenshot({ path: 'test-results/workspace-git/file-badge.png' })
    await sourceControl.click()
    const changes = panel.getByRole('region', { name: '更改', exact: true })
    await changes.getByRole('button', { name: 'drafts', expanded: true }).click()
    expect((await history.boundingBox())!.height).toBeCloseTo(resizedHeight, 0)
    await changes.getByRole('button', { name: '切换为列表' }).click()
    expect(await changes.getByRole('button', { name: 'src / editor' }).count()).toBe(0)
    await changes.getByRole('button', { name: '切换为目录树' }).click()
    await page.screenshot({
      path: 'test-results/workspace-git/toolbar-34.png',
      clip: toolbarClip,
      animations: 'disabled'
    })
    await panel
      .getByRole('region', { name: '已暂存的更改' })
      .getByTitle(path, { exact: true })
      .click()
    await diff.getByText('export const preview = "staged"', { exact: true }).waitFor()
    await changes.getByTitle(path, { exact: true }).click()
    await diff.getByText('export const preview = "auto"', { exact: true }).waitFor()
    expect(await panel.getByRole('tab').count()).toBe(4)
    await panel.screenshot({ path: 'test-results/workspace-git/changes-and-history.png' })

    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html[data-theme="dark"]').waitFor()
    await setElectronContentSize(app, { width: 960, height: 680 })
    await changes.waitFor({ state: 'hidden' })
    const selectedTab = panel.getByRole('tab', { selected: true })
    await pollUntilState({
      description: 'the active diff tab and its close button to fit inside the compact tab strip',
      observe: () =>
        selectedTab.evaluate((tab) => {
          const bounds = tab.parentElement!.getBoundingClientRect()
          const strip = tab.closest('[role="tablist"]')!.getBoundingClientRect()
          return { left: bounds.left - strip.left, right: strip.right - bounds.right }
        }),
      accept: ({ left, right }) => left >= -1 && right >= -1,
      timeoutMs: 5000
    })
    await sourceControl.click()
    await changes.getByTitle(path, { exact: true }).click()
    await diff.getByText('export const preview = "auto"', { exact: true }).waitFor()
    expect(await diff.evaluate((element) => document.activeElement === element)).toBe(true)
    const darkAdded = rows.filter({ hasText: '"auto"' })
    const darkRemoved = rows.filter({ hasText: '"staged"' })
    await checkUnifiedLayout(darkRemoved, darkAdded)
    expect((await lineColors(darkAdded))[2]).toBe('rgb(64, 201, 119)')
    expect((await lineColors(darkRemoved))[2]).toBe('rgb(250, 66, 62)')
    expect(
      await darkAdded.locator('.hljs-string').evaluate((node) => getComputedStyle(node).color)
    ).toBe('rgb(133, 223, 123)')
    await checkToolbar('34')
    await panel.screenshot({ path: 'test-results/workspace-git/compact-diff.png' })
    await page.getByRole('button', { name: '语言', exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'English' }).click()
    const english = page.getByRole('complementary', { name: 'Workspace files' })
    await english.getByRole('button', { name: 'Source control' }).press('Enter')
    const compactHistory = english.getByRole('region', { name: 'Commit history' })
    await compactHistory.waitFor()
    await pollUntilState({
      description: 'the compact sidebar to restore the same history fraction',
      observe: async () => {
        const sidebar = (await english.locator('.workspace-git').boundingBox())!
        return (
          (await compactHistory.boundingBox())!.height -
          (sidebar.height * resizedHeight) / sidebarBox.height
        )
      },
      accept: (difference) => Math.abs(difference) <= 1,
      timeoutMs: 5000
    })
    await english.screenshot({ path: 'test-results/workspace-git/compact-history.png' })
    await english.press('Escape')
    await english.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Files', exact: true }).click()
    await english.getByRole('tab', { name: /Working tree changes/, selected: true }).waitFor()
    expect(await english.getByRole('tab').count()).toBe(4)
    await english.getByRole('tab', { name: path, exact: true }).click()
    await english.getByRole('textbox', { name: 'Edit ' + path }).waitFor()
  },
  electronScenarioTimeoutMs
)
