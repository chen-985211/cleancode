// @vitest-environment node
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join, dirname, basename } from 'node:path'
import type { Locator } from 'playwright'
import {
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  expectDesktopRuntime,
  launchApp,
  teardownE2eScenario,
  type E2eScenarioResources
} from '../support/e2eWorkbench'
import { execGit } from '../support/e2eGitProject'
import { pollUntilState } from '../support/e2ePolling'

async function settingsControlFill(control: Locator) {
  const style = await control.evaluate((element) => {
    const css = getComputedStyle(element)
    return {
      height: css.height,
      fill: css.backgroundColor,
      shadow: css.boxShadow,
      hasBorder: css.borderTopWidth !== '0px' && css.borderTopColor !== 'rgba(0, 0, 0, 0)'
    }
  })
  expect(style.height).toBe('28px')
  expect(style.hasBorder).toBe(false)
  expect(style.shadow).toBe('none')
  expect(style.fill).not.toBe('rgba(0, 0, 0, 0)')
  return style.fill
}

async function segmentStyle(group: Locator) {
  return group.evaluate((element) => {
    const track = getComputedStyle(element)
    const button = getComputedStyle(element.querySelector('button')!)
    const material = element.querySelector('[aria-hidden="true"].selection-motion-indicator')
    const thumb = material
      ? getComputedStyle(material)
      : getComputedStyle(element.querySelector('.elastic-segment__material')!, '::before')
    return {
      height: element.clientHeight,
      inset: track.padding,
      track: track.backgroundColor,
      radius: track.borderRadius,
      thumb: thumb.backgroundColor,
      thumbRadius: thumb.borderRadius,
      font: button.fontSize,
      weight: button.fontWeight
    }
  })
}

async function solidCanvasColor(surface: Locator) {
  const { image, color } = await surface.evaluate((element) => {
    const style = getComputedStyle(element)
    return { image: style.backgroundImage, color: style.backgroundColor }
  })
  expect(image).toBe('none')
  expect(color).not.toBe('rgba(0, 0, 0, 0)')
  return color
}

describe('application preferences in the desktop runtime', () => {
  let resources: E2eScenarioResources
  afterEach(async ({ task }) => {
    await teardownE2eScenario({
      resources,
      taskName: task.name,
      taskFailed: task.result?.state === 'fail',
      cleanupWorkbenchArtifacts: async ({ projectDirectory }) => {
        await rm(join(dirname(projectDirectory), 'worktrees', basename(projectDirectory)), {
          recursive: true,
          force: true
        })
      }
    })
  })
  it(
    'keeps the same settings categories across layouts, switches language, previews a terminal and applies project defaults',
    async () => {
      resources = {}
      const workbench = await createE2eWorkbench('cleancode-settings')
      resources.workbench = workbench
      const cwd = workbench.projectDirectory
      for (const args of [
        ['init', '--initial-branch=main'],
        [
          '-c',
          'user.name=Tester',
          '-c',
          'user.email=test@example.com',
          'commit',
          '--allow-empty',
          '-m',
          'initial'
        ]
      ])
        await execGit(cwd, args)
      await writeFile(join(cwd, 'local.ini'), 'local fixture')
      const app = await launchApp(workbench)
      resources.electronApp = app
      const page = await app.firstWindow()
      resources.page = page
      await page.waitForLoadState('domcontentloaded')
      await expectDesktopRuntime(page)
      page.setDefaultTimeout(10000)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const nav = page.getByRole('navigation', { name: '设置导航' })
      const current = page.locator('[data-application-settings-pane-role="current"]')
      const checkPane = async () => {
        const dividers = await current.evaluate(async (layer) => {
          await Promise.all(layer.getAnimations().map((animation) => animation.finished))
          const rows = layer.querySelectorAll(
            '.settings-group-surface > *, .pref-row, .workspace-copy-list li, .application-diagnostics-action'
          )
          return Array.from(rows)
            .filter((row) => getComputedStyle(row).borderBlockWidth !== '0px')
            .map((row) => row.getAttribute('data-setting') ?? row.className)
        })
        expect(dividers).toEqual([])
      }
      const capture = async (name: string) => {
        await checkPane()
        await page
          .locator('#application-settings-dialog[data-surface-motion-state="open"]')
          .waitFor()
        await page.screenshot({ path: 'test-results/settings/' + name + '.png', scale: 'css' })
      }
      const gear = button('设置')
      const settingsBounds = (await gear.boundingBox())!
      const task = (await button('任务').locator('svg').boundingBox())!
      const favoritesBounds = (await button('收藏模板').boundingBox())!
      const bar = (await page.locator('.app-shell__statusbar').boundingBox())!
      expect(settingsBounds.x + settingsBounds.width / 2).toBeCloseTo(task.x + task.width / 2)
      expect(settingsBounds.y + settingsBounds.height / 2).toBeCloseTo(bar.y + bar.height / 2)
      expect(settingsBounds.width).toBe(32)
      expect(settingsBounds.height).toBe(settingsBounds.width)
      expect(favoritesBounds.x - (bar.x + bar.width)).toBeGreaterThanOrEqual(6)
      expect(favoritesBounds.y + favoritesBounds.height / 2).toBeCloseTo(bar.y + bar.height / 2)
      expect(favoritesBounds.width).toBeGreaterThanOrEqual(30)
      const canvasBounds = (await page.locator('.app-shell__workspace').boundingBox())!
      expect(
        canvasBounds.x + canvasBounds.width - favoritesBounds.x - favoritesBounds.width
      ).toBeLessThanOrEqual(12)
      await button('收起侧边栏').click()
      await gear.waitFor({ state: 'hidden' })
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Comma' : 'Control+Comma')
      await button('返回工作区').click()
      await page.locator('#application-settings-dialog').waitFor({ state: 'detached' })
      const expand = button('展开侧边栏')
      expect(await expand.evaluate((el) => el === document.activeElement)).toBe(true)
      await expand.click()
      await page.locator('#project-sidebar [data-project-sidebar-motion-state=expanded]').waitFor()
      await button('添加项目').click()
      await page.locator('.project-switch__button[aria-pressed="true"]').waitFor()
      const wide = { width: 1052, height: 828 }
      await page.setViewportSize(wide)
      const noOverflow = async () =>
        expect(await current.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      // The press animation should never move the hit target away from a click near the edge.
      await gear.hover({ position: { x: 6, y: 18 } })
      const beforePress = await gear.boundingBox()
      await page.mouse.down()
      try {
        expect(await gear.boundingBox()).toEqual(beforePress)
      } finally {
        await page.mouse.up()
      }
      await page.getByRole('heading', { name: '通用', exact: true }).waitFor()
      const categories = await nav.getByRole('button').allTextContents()
      expect(categories).toHaveLength(10)
      expect(categories).not.toContain('数据与存储')
      expect(await page.getByText('默认外部编辑器').count()).toBe(0)
      await capture('general')
      const generalCard = current.locator('.settings-group-surface')
      expect(await generalCard.count()).toBe(1)
      const generalNav = nav.getByRole('button', { name: '通用', exact: true })
      const navTop = await generalNav.evaluate((el) => el.getBoundingClientRect().top)
      const systemTitle = current.getByRole('heading', { level: 3 })
      expect(await systemTitle.innerText()).toBe('系统')
      expect(await systemTitle.evaluate((el) => el.getBoundingClientRect().top)).toBe(navTop)
      const pane = async (name: string) => {
        await nav.getByRole('button', { name, exact: true }).click()
        await page.getByRole('heading', { name, exact: true }).waitFor()
        await checkPane()
        const top = await current.evaluate(
          (layer) => layer.firstElementChild!.getBoundingClientRect().top
        )
        expect(top, name).toBe(navTop)
      }
      const rowLayout = await generalCard.evaluate((card) =>
        Array.from(card.querySelectorAll('.pref-row'), (row) => ({
          name: row.querySelector('strong')!.textContent,
          height: row.getBoundingClientRect().height,
          inset:
            row.firstElementChild!.getBoundingClientRect().left -
            card.getBoundingClientRect().left -
            card.clientLeft
        }))
      )
      expect(rowLayout).toEqual([
        { name: '语言', height: 48, inset: 14 },
        { name: '开机启动', height: 48, inset: 14 },
        { name: '最小化到系统托盘', height: 48, inset: 14 },
        { name: '关闭到系统托盘', height: 48, inset: 14 },
        { name: 'Agent 工作时防止休眠', height: 48, inset: 14 },
        { name: '默认浏览器', height: 48, inset: 14 }
      ])
      const login = current.getByRole('switch', { name: '开机启动' })
      expect(await login.isDisabled()).toBe(true)
      const minimize = current.getByRole('switch', { name: '最小化到系统托盘' })
      const close = current.getByRole('switch', { name: '关闭到系统托盘' })
      await minimize.click()
      await current.getByRole('switch', { name: '最小化到系统托盘', checked: true }).waitFor()
      expect(await close.isChecked()).toBe(false)
      await minimize.click()
      await current.getByRole('switch', { name: '最小化到系统托盘', checked: false }).waitFor()
      const lightFill = await settingsControlFill(button('语言'))
      const dividers = await nav
        .getByRole('button')
        .evaluateAll((items) =>
          items
            .filter((item) => getComputedStyle(item, '::after').content !== 'none')
            .map((item) => item.textContent)
        )
      expect(dividers).toEqual([])
      const sideColor = await nav.evaluate((el) => getComputedStyle(el).backgroundColor)
      expect(
        await page
          .locator('.application-settings-header')
          .evaluate((el) => getComputedStyle(el).backgroundColor)
      ).toBe(sideColor)

      await button('语言').click()
      await page.getByRole('menuitemradio', { name: 'English' }).click()
      await page.getByRole('heading', { name: 'General', exact: true }).waitFor()
      await capture('english')
      await page.setViewportSize({ width: 600, height: 730 })
      await page.locator('.application-settings-picker').waitFor()
      expect(await systemTitle.innerText()).toBe('System')
      const compactGap = await systemTitle.evaluate(
        (el) =>
          el.getBoundingClientRect().top -
          document.querySelector('.application-settings-breadcrumb')!.getBoundingClientRect().bottom
      )
      expect(compactGap).toBe(20)
      await page.setViewportSize({ width: 360, height: 730 })
      expect(
        await generalCard
          .locator('.pref-row')
          .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height))
      ).toEqual(rowLayout.map((row) => row.height))
      await page.setViewportSize(wide)
      await page
        .locator('.application-settings-navigation')
        .getByRole('button', { name: 'Agents', exact: true })
        .click()
      await button('Detect again').waitFor()
      await current.getByText('Checking', { exact: true }).first().waitFor({ state: 'hidden' })
      expect(await current.getByText("Check why an agent won't start").count()).toBe(0)
      await page.setViewportSize({ width: 600, height: 730 })
      await page.locator('.application-settings-picker').waitFor()
      await noOverflow()
      await capture('agents-english-compact')
      expect(
        await current
          .getByRole('group', { name: 'Agent permissions' })
          .getByRole('button')
          .allTextContents()
      ).toEqual(['Yolo', 'Manual'])
      await page.setViewportSize(wide)
      await page
        .locator('.application-settings-navigation')
        .getByRole('button', { name: 'Workspaces', exact: true })
        .click()
      await button('Choose files').waitFor()
      await capture('workspace-english')
      await page.setViewportSize({ width: 600, height: 810 })
      await page.locator('.application-settings-picker').waitFor()
      await button('Choose files').scrollIntoViewIfNeeded()
      await noOverflow()
      await capture('workspace-english-compact')
      await page.setViewportSize(wide)
      const interfaceTab = page
        .locator('.application-settings-navigation')
        .getByRole('button', { name: 'User interface', exact: true })
      await interfaceTab.click()
      await page.getByRole('heading', { name: 'User interface', exact: true }).waitFor()
      const englishTheme = current.getByRole('radiogroup', { name: 'Theme', exact: true })
      expect(await englishTheme.getByRole('radio', { name: 'Match system' }).isChecked()).toBe(true)
      const font = current.getByRole('spinbutton', { name: 'Interface font size' })
      const defaultSize = await font.inputValue()
      expect(defaultSize).toBe('13')
      await font.fill('17')
      await page
        .locator('.application-settings-navigation')
        .getByRole('button', { name: 'Workspaces', exact: true })
        .click()
      await button('Choose files').waitFor()
      await page.setViewportSize({ width: 600, height: 730 })
      await button('Choose files').scrollIntoViewIfNeeded()
      await noOverflow()
      await capture('workspace-english-large')
      const actions = current.locator('.workspace-file-actions')
      expect(await actions.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.setViewportSize(wide)
      await interfaceTab.click()
      await page.setViewportSize({ width: 390, height: 720 })
      await page.locator('.application-settings-picker').waitFor()
      expect(
        await englishTheme.evaluate((el) =>
          [el, ...el.querySelectorAll('button')].every(
            (item) => item.scrollWidth <= item.clientWidth + 1
          )
        )
      ).toBe(true)
      await font.fill(defaultSize)
      await page.setViewportSize({ width: 600, height: 730 })
      await page.locator('.application-settings-picker').waitFor()
      await noOverflow()
      await capture('english-compact')
      await page.setViewportSize(wide)
      await page
        .locator('.application-settings-navigation')
        .getByRole('button', { name: 'General', exact: true })
        .click()
      await page.getByRole('heading', { name: 'General', exact: true }).waitFor()
      await button('Language').click()
      await page.getByRole('menuitemradio', { name: '简体中文' }).click()
      await pane('用户界面')
      await capture('appearance')
      const fontSearch = page.getByRole('searchbox', { name: '搜索字体' })
      await button('界面字体').click()
      await fontSearch.fill('系统默认')
      await fontSearch.press('Enter')
      await page.locator('.choice-select-menu').waitFor({ state: 'detached' })
      expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain(
        'system-ui'
      )
      await button('界面字体').click()
      await page.getByRole('menuitemradio', { name: '默认（Geist）', exact: true }).click()
      await page.locator('.choice-select-menu').waitFor({ state: 'detached' })
      const groupGap = await current.evaluate((layer) => {
        const [first, second] = layer.querySelectorAll('.prefs-pane > section')
        return second.getBoundingClientRect().top - first.getBoundingClientRect().bottom
      })
      expect(groupGap).toBe(16)
      expect(await settingsControlFill(current.locator('.pref-size'))).toBe(lightFill)
      const path = page.locator('.application-settings-breadcrumb')
      expect(await path.count()).toBe(1)
      expect(await path.innerText()).toMatch(/设置\s*\/\s*用户界面/)
      const measureColumn = async (width: number) => {
        await page.setViewportSize({ ...wide, width })
        const inset = await path.evaluate(
          (el) =>
            el.querySelector('h1')!.getBoundingClientRect().left -
            el.getBoundingClientRect().left -
            el.clientLeft
        )
        expect(inset).toBe(20)
        return current.evaluate((layer) => {
          const card = layer.querySelector('.settings-group-surface')!.getBoundingClientRect()
          const bounds = layer.getBoundingClientRect()
          return {
            width: card.width,
            left: card.left - bounds.left,
            right: bounds.right - card.right
          }
        })
      }
      const medium = await measureColumn(1300)
      const large = await measureColumn(1600)
      const restored = await measureColumn(wide.width)
      expect(restored.left).toBe(20)
      expect(medium.width).toBe(880)
      expect(large.width).toBe(medium.width)
      expect(medium.width).toBeGreaterThan(restored.width)
      for (const column of [medium, large, restored]) {
        expect(Math.abs(column.left - column.right)).toBeLessThan(1)
        expect(column.left).toBeGreaterThanOrEqual(20)
      }
      expect(await current.getByRole('heading', { level: 2 }).count()).toBe(0)
      const caption = current.getByRole('heading', { name: '外观', exact: true })
      const captionStyle = await caption.evaluate((el) => {
        const card = el.nextElementSibling!
        const label = card.querySelector('strong')!
        return {
          gap: card.getBoundingClientRect().top - el.getBoundingClientRect().bottom,
          smaller:
            parseFloat(getComputedStyle(el).fontSize) <
            parseFloat(getComputedStyle(label).fontSize),
          muted: getComputedStyle(el).color !== getComputedStyle(label).color
        }
      })
      expect(captionStyle).toEqual({ gap: 6, smaller: true, muted: true })
      const themes = current.getByRole('radiogroup', { name: '主题' })
      const themeOptions = themes.getByRole('radio')
      expect(await themeOptions.allTextContents()).toEqual(['浅色', '深色', '跟随系统'])
      expect(await themeOptions.locator('svg').count()).toBe(3)
      expect(await segmentStyle(themes)).toMatchObject({ height: 34, inset: '3px' })
      expect(await current.getByRole('heading', { level: 3 }).allTextContents()).toEqual([
        '外观',
        '画布',
        'TODO'
      ])
      const fontSize = () =>
        nav
          .getByRole('button', { name: '用户界面' })
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      const initialSize = await fontSize()
      await button('增大界面字号').click()
      expect(await fontSize()).toBe(initialSize + 1)
      const indicatorDelta = await nav.evaluate((sidebar) => {
        const active = sidebar.querySelector('[aria-current="page"]')!
        const indicator = sidebar.querySelector('.application-settings-navigation__selection')!
        return Math.abs(
          active.getBoundingClientRect().width - indicator.getBoundingClientRect().width
        )
      })
      expect(indicatorDelta).toBeLessThanOrEqual(1)
      await button('减小界面字号').click()
      expect(await current.getByText(/界面间距|界面动画/).count()).toBe(0)
      const canvas = page.locator('.canvas-surface .react-flow').first()
      const contrast = page.getByRole('slider', { name: '背景对比度' })
      const previewColor = async () => {
        const color = await solidCanvasColor(canvas)
        expect(await solidCanvasColor(page.getByRole('img', { name: '画布预览' }))).toBe(color)
        return color
      }
      await themes.getByRole('radio', { name: '浅色' }).click()
      await page.locator('html[data-theme="light"]').waitFor()
      await pane('Agent')
      await button('重新检测').waitFor()
      await current.getByText('正在检测', { exact: true }).first().waitFor({ state: 'hidden' })
      expect(await current.getByText('检查 Agent 为什么无法启动').count()).toBe(0)
      expect(await current.getByRole('heading', { name: /^已安装/ }).count()).toBe(1)
      expect(await current.getByRole('heading', { name: /^未安装/ }).count()).toBe(1)
      expect(await current.locator('.agent-settings-row').count()).toBe(11)
      await capture('agents-light')
      const permissions = current.getByRole('group', { name: '智能体权限' })
      expect(await permissions.getByRole('button').allTextContents()).toEqual(['Yolo', '手动'])
      const defaultsHeading = current.getByRole('heading', { name: 'Agent 默认设置', exact: true })
      expect(
        await defaultsHeading.evaluate((el) => {
          const style = getComputedStyle(el)
          return [style.fontSize, style.fontWeight, style.marginLeft]
        })
      ).toEqual(['11px', '600', '2px'])

      await pane('工作区')
      await button('选择文件').waitFor()
      expect(await current.getByRole('heading', { level: 3 }).allTextContents()).toEqual([
        'Agent',
        '模板'
      ])
      const cards = current.locator('.settings-group-surface')
      expect(await cards.count()).toBe(3)
      const gaps = await cards.evaluateAll((elements) => {
        const bounds = elements.map((element) => element.getBoundingClientRect())
        return bounds.slice(1).map((rect, i) => rect.top - bounds[i].bottom)
      })
      expect(gaps).toEqual([16, 16])
      await capture('workspace-light')
      expect(await settingsControlFill(button('分支名前缀'))).toBe(lightFill)
      expect(await settingsControlFill(button('选择文件'))).toBe(lightFill)
      await pane('用户界面')
      await capture('canvas-light')
      const initialLight = await previewColor()
      await contrast.press('Home')
      const lowLight = await previewColor()
      await contrast.press('End')
      expect(new Set([initialLight, lowLight, await previewColor()]).size).toBe(3)
      await contrast.press('Home')
      await themes.getByRole('radio', { name: '深色' }).click()
      await page.locator('html[data-theme="dark"]').waitFor()
      await page.setViewportSize({ width: 620, height: 740 })
      await button('设置导航').waitFor()
      await noOverflow()
      expect(await themes.getByRole('radio', { name: '深色' }).isChecked()).toBe(true)
      await capture('compact')
      await button('设置导航').click()
      expect(await page.getByRole('menuitemradio').allTextContents()).toEqual(categories)
      await page.getByRole('menuitemradio', { name: '用户界面', exact: true }).click()
      await current.getByRole('heading', { name: '画布' }).waitFor()
      await noOverflow()
      await page.setViewportSize(wide)
      await capture('canvas')
      const interfaceSegments = await current.getByRole('radiogroup').all()
      expect(interfaceSegments).toHaveLength(3)
      const interfaceStyles = await Promise.all(interfaceSegments.map(segmentStyle))
      const lowDark = await previewColor()
      expect(lowDark).not.toBe(lowLight)
      const viewport = canvas.locator('.react-flow__viewport')
      const transform = await viewport.evaluate((el) => el.style.transform)
      await contrast.press('End')
      const highDark = await previewColor()
      expect(highDark).not.toBe(lowDark)
      expect(await viewport.evaluate((el) => el.style.transform)).toBe(transform)
      await pane('快捷键')
      await capture('shortcuts')
      const darkFill = await settingsControlFill(button('全部恢复默认'))
      expect(darkFill).not.toBe(lightFill)
      const lookup = button('按快捷键搜索')
      const globalSearch = page.getByRole('combobox', { name: '搜索设置' })
      await globalSearch.fill('光标闪烁')
      await globalSearch.press('Enter')
      await current.getByRole('switch', { name: '光标闪烁' }).waitFor()
      expect(await current.evaluate((el) => el.contains(document.activeElement))).toBe(true)
      await pane('快捷键')
      await page.getByRole('searchbox', { name: '搜索快捷键' }).fill('新建终端')
      expect(await button('修改“新建 Agent”快捷键').count()).toBe(0)
      await lookup.click()
      const shortcutInput = page.getByRole('searchbox', { name: '按快捷键搜索' })
      await shortcutInput.press(process.platform === 'darwin' ? 'Meta+t' : 'Control+t')
      expect(await shortcutInput.inputValue()).not.toBe('')
      await button('修改“新建终端”快捷键').waitFor()
      expect(await button('修改“新建 Agent”快捷键').count()).toBe(0)
      await pane('通知')
      await capture('notifications')
      const notificationChoice = page.getByRole('checkbox', { name: 'Agent 等待输入 · 声音' })
      await notificationChoice.check()
      await pane('快捷键')
      expect(await lookup.getAttribute('aria-pressed')).toBe('false')
      await button('修改“新建 Agent”快捷键').waitFor()
      await pane('通知')
      expect(await notificationChoice.isChecked()).toBe(true)
      await pane('终端')
      const preview = current.getByRole('region', { name: '终端预览' })
      await preview.locator('.xterm-screen').waitFor()
      const terminalTitle = path.getByRole('heading', { name: '终端' })
      const headingTop = () => terminalTitle.evaluate((el) => el.getBoundingClientRect().top)
      const beforeScroll = await headingTop()
      await current.evaluate((el) => el.scrollTo(0, el.scrollHeight))
      expect(await current.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
      expect(await headingTop()).toBe(beforeScroll)
      await current.evaluate((el) => el.scrollTo(0, 0))
      const cursor = preview.locator('.xterm-cursor')
      await cursor.waitFor({ timeout: 3000 })
      expect(await cursor.evaluate((el) => getComputedStyle(el).animationName)).not.toBe('none')
      await page.getByRole('switch', { name: '光标闪烁' }).click()
      await pollUntilState({
        description: 'preview stops blinking after the setting changes',
        timeoutMs: 5000,
        observe: () => cursor.evaluate((el) => getComputedStyle(el).animationName),
        accept: (name) => name === 'none'
      })
      await current.evaluate((el) => el.scrollTo(0, 0))
      const size = current.getByRole('spinbutton', { name: '终端字号' })
      const firstLine = preview.locator('.xterm-rows > div').first()
      const terminalLayout = async () => ({
        previewHeight: await preview.evaluate((el) => el.getBoundingClientRect().height),
        sizeTop: await size.evaluate((el) => el.getBoundingClientRect().top)
      })
      const initialLayout = await terminalLayout()
      await size.fill('22')
      await pollUntilState({
        description: 'terminal preview uses the largest font size',
        timeoutMs: 3000,
        observe: () => firstLine.evaluate((el) => getComputedStyle(el).fontSize),
        accept: (font) => font === '22px'
      })
      expect(await terminalLayout()).toEqual(initialLayout)
      await current.getByRole('slider', { name: '行高' }).press('End')
      await button('将行高恢复为默认值 1.32').waitFor()
      expect(await terminalLayout()).toEqual(initialLayout)
      await button('将行高恢复为默认值 1.32').click()
      await button('将终端字号恢复为默认值 13 px').click()
      await pollUntilState({
        description: 'the default font size restores the complete terminal sample',
        timeoutMs: 3000,
        observe: () =>
          firstLine.evaluate((el) => ({
            font: getComputedStyle(el).fontSize,
            text: el.textContent
          })),
        accept: ({ font, text }) => font === '13px' && text.includes('~/cleancode')
      })
      await cursor.waitFor()
      expect(await terminalLayout()).toEqual(initialLayout)
      await capture('terminal')
      const terminalFont = button('终端字体')
      const selectFont = async (name: string) => {
        await terminalFont.click()
        await fontSearch.fill(name.toLowerCase())
        await page.getByRole('menuitemradio', { name, exact: true }).click()
        await page.locator('.choice-select-menu').waitFor({ state: 'detached' })
        return terminalFont.evaluate((el) => el.getBoundingClientRect().width)
      }
      const shortWidth = await selectFont('Fira Code')
      const longWidth = await selectFont('Cascadia Code')
      expect(longWidth).toBeGreaterThan(shortWidth)
      expect(longWidth).toBeLessThanOrEqual(240)
      expect(await settingsControlFill(terminalFont)).toBe(darkFill)
      expect(await settingsControlFill(current.locator('.pref-size'))).toBe(darkFill)
      const cursorStyle = await segmentStyle(current.getByRole('radiogroup', { name: '光标样式' }))
      expect(cursorStyle).toMatchObject({ height: 34, inset: '3px' })
      const terminalSegments = await current.getByRole('radiogroup').all()
      expect(terminalSegments).toHaveLength(3)
      const terminalStyles = await Promise.all(terminalSegments.map(segmentStyle))
      for (const style of [...interfaceStyles, ...terminalStyles])
        expect(style).toEqual(cursorStyle)
      expect(await current.getByRole('switch', { name: '终端实时预览' }).count()).toBe(0)
      await pane('通知')
      await notificationChoice.waitFor()
      await pane('终端')
      await cursor.waitFor()
      expect(await terminalFont.innerText()).toBe('Cascadia Code')
      expect(await cursor.evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
      await pane('Agent')
      await button('重新检测').waitFor()
      await current.getByText('正在检测', { exact: true }).first().waitFor({ state: 'hidden' })
      await noOverflow()
      await capture('agents')
      expect(await settingsControlFill(button('重新检测'))).toBe(darkFill)
      expect(await segmentStyle(permissions)).toEqual(cursorStyle)
      await pane('工作区')
      await button('分支名前缀').waitFor()
      expect(await current.getByRole('textbox').count()).toBe(0)
      expect(await current.getByRole('switch', { name: '预览新工作区' }).count()).toBe(0)
      await button('分支名前缀').click()
      await page.getByRole('menuitem', { name: '管理自定义前缀…' }).click()
      const custom = page.getByRole('textbox', { name: '自定义前缀' })
      await custom.waitFor()
      expect(await custom.evaluate((el) => el === document.activeElement)).toBe(true)
      await custom.fill('team/')
      await button('确定').click()
      await page.locator('.prefix-overlay').waitFor({ state: 'detached' })
      expect(await button('分支名前缀').innerText()).toBe('team/')
      await button('手动输入路径').click()
      const paths = current.getByRole('textbox', { name: '文件路径' })
      await paths.fill('../outside.ini')
      expect(await paths.getAttribute('aria-invalid')).toBe('true')
      await current.evaluate((el) => el.scrollTo(0, el.scrollHeight))
      await noOverflow()
      await capture('workspace-custom')
      await button('放弃无效修改').click()
      await button('分支名前缀').click()
      await page.getByRole('menuitemradio', { name: 'feat/' }).click()
      await page.locator('.choice-select-menu').waitFor({ state: 'detached' })
      await page.keyboard.press('Tab')
      expect(await button('选择文件').evaluate((el) => el === document.activeElement)).toBe(true)
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        button('选择文件').click()
      ])
      await chooser.setFiles(join(cwd, 'local.ini'))
      await button('移除 local.ini').waitFor()
      await pollUntilState({
        description: 'saved project defaults for the branch form',
        timeoutMs: 10000,
        observe: () =>
          page.evaluate(
            async (projectDirectory) =>
              (await window.cleancode!.getWorkspaceDefaults({ projectDirectory })).defaults
                .creation,
            cwd
          ),
        accept: (value) =>
          value?.files[0] === 'local.ini' &&
          value.prefix === 'feat/' &&
          value.customPrefixes?.includes('team/') === true
      })
      await button('移除 local.ini').scrollIntoViewIfNeeded()
      await noOverflow()
      await capture('workspace-files')
      await pane('CleanCode MCP')
      await pane('问题反馈')
      await pane('通用')
      await pane('工作区')
      await button('移除 local.ini').waitFor()
      await capture('workspace')
      expect(await button('分支名前缀').textContent()).toContain('feat/')
      expect(await current.getByRole('region', { name: '新工作区预览' }).count()).toBe(0)
      await button('返回工作区').click()
      await page.locator('#application-settings-dialog').waitFor({ state: 'hidden' })
      expect(await solidCanvasColor(canvas)).toBe(highDark)
      await page.screenshot({ path: 'test-results/settings/workbench-dark.png', scale: 'css' })
      await page.locator('.project-switch__button').click({ button: 'right' })
      await page.getByRole('menuitem', { name: '新建Worktree…', exact: true }).click()
      const input = page.getByLabel('分支名称', { exact: true })
      await pollUntilState({
        description: 'prefilled branch name',
        timeoutMs: 10000,
        observe: () => input.inputValue(),
        accept: (value) => value === 'feat/'
      })
      await input.fill('feat/test')
      await button('创建 Worktree').click()
      await page.getByRole('dialog', { name: '新建分支工作区' }).waitFor({ state: 'hidden' })
      expect(
        await readFile(
          join(dirname(cwd), 'worktrees', basename(cwd), 'feat', 'test', 'local.ini'),
          'utf8'
        )
      ).toBe('local fixture')
    },
    electronScenarioTimeoutMs
  )
})
