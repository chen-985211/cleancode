import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, type Locator } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import { EventEmitter } from 'node:events'
import { selectProjectStyle } from '../../support/e2eProjectSidebar'
import packageJson from '../../../package.json'
import { createApplicationUpdateService } from '../../../src/platform/electron-main/applicationUpdateService'
import type { UpdateFixtureWindow } from '../../fixtures/presentation/applicationUpdate'
import { createElectronTestEnvironment } from '../../support/electronTestEnvironment'

let server: ViteDevServer
let baseUrl: string
beforeAll(async () => {
  server = await createServer({
    configFile: false,
    plugins: [react()],
    server: { host: '127.0.0.1', port: 0, hmr: false }
  })
  await server.listen()
  baseUrl = server.resolvedUrls!.local[0]!
}, 30_000)
afterAll(async () => {
  await server?.close()
})

describe('application update Electron UI', () => {
  it.each(['light', 'dark'] as const)(
    'checks, downloads on demand, retries in place, and recovers a deferred update in %s',
    async (theme) => {
      const directory = await mkdtemp(join(tmpdir(), 'cleancode-update-ui-'))
      const output = join(process.cwd(), 'test-results', 'application-update')
      await mkdir(output, { recursive: true })
      const application = await electron.launch({
        args: [
          join(process.cwd(), 'tests', 'fixtures', 'platform', 'applicationUpdateWindow.mjs'),
          `--user-data-dir=${directory}`
        ],
        env: createElectronTestEnvironment()
      })
      let finishCheck!: () => void
      const releaseMetadata = new Promise<void>((resolve) => {
        finishCheck = resolve
      })
      const updater = Object.assign(new EventEmitter(), {
        checkForUpdates: vi.fn(async () => {
          await releaseMetadata
          updater.emit('update-available', { version: '0.2.0' })
        }),
        downloadUpdate: vi.fn(async () => undefined).mockRejectedValueOnce(new Error('offline')),
        quitAndInstall: vi.fn()
      })
      // Use the production session owner outside the renderer so navigation cannot reset it.
      const updateService = createApplicationUpdateService({
        updater,
        prepareRestart: async () => undefined,
        restartAfterFailedInstall: async () => undefined
      })
      try {
        const page = await application.firstWindow()
        const errors: string[] = []
        page.on('pageerror', (error) => errors.push(error.message))
        const readUpdate = vi.fn(async () => updateService.getSnapshot())
        await page.exposeFunction('readUpdate', readUpdate)
        await page.exposeFunction('checkUpdate', () => updateService.check())
        await page.exposeFunction('downloadUpdate', ({ version }: { version: string }) =>
          updateService.download(version)
        )
        await page.exposeFunction('installUpdate', ({ version }: { version: string }) =>
          updateService.install(version)
        )
        const claimPrompt = vi.fn((command: { readonly version: string }) =>
          updateService.claimPrompt(command.version)
        )
        await page.exposeFunction('claimUpdatePrompt', claimPrompt)
        updateService.subscribe((snapshot) => {
          void page
            .evaluate((value) => (window as UpdateFixtureWindow).publishUpdate(value), snapshot)
            .catch((error: Error) => errors.push(error.message))
        })
        const windowState = await application.evaluate(({ BrowserWindow, screen }) => {
          const window = BrowserWindow.getAllWindows()[0]!
          return {
            visible: window.isVisible(),
            focused: window.isFocused(),
            outside:
              window.getBounds().x >=
              Math.max(...screen.getAllDisplays().map(({ bounds }) => bounds.x + bounds.width))
          }
        })
        expect(windowState).toEqual({ visible: true, focused: false, outside: true })
        const platform = theme === 'dark' ? 'other' : 'mac'
        if (theme === 'dark') {
          await application.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()[0]!.setContentSize(720, 760)
          )
        }
        await page.emulateMedia({
          colorScheme: theme,
          reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference'
        })
        const fixtureUrl = `${baseUrl}tests/fixtures/presentation/applicationUpdate.html?theme=${theme}&locale=${theme === 'dark' ? 'en' : 'zh-CN'}&shortcutPlatform=${platform}`
        readUpdate.mockResolvedValueOnce({
          revision: 0,
          status: 'unavailable',
          version: null,
          percent: null,
          unavailableReason: 'unsigned'
        })
        await page.goto(fixtureUrl + '&about')
        await page.locator('.application-update-footer').waitFor()
        await selectProjectStyle(page, theme === 'dark' ? 'Tree' : '树状')
        await page.locator('#sidebar-projects[data-style-enter]').waitFor({ state: 'detached' })
        const gear = page.getByRole('button', {
          name: theme === 'dark' ? 'Settings' : '设置',
          exact: true
        })
        const gearBounds = (await gear.boundingBox())!
        expect(gearBounds).toMatchObject({ width: 32, height: 32 })
        const settingsIcon = gear.locator('svg')
        expect(await settingsIcon.getAttribute('data-icon-glyph')).toBe('gear-six')
        const gearGlyph = (await settingsIcon.boundingBox())!
        expect(gearGlyph).toMatchObject({ width: 16, height: 16 })
        expect(gearGlyph.x - gearBounds.x).toBe(8)
        expect(gearGlyph.y - gearBounds.y).toBe(8)
        expect(await gear.evaluate((button) => button.clientWidth)).toBe(24)
        const row = page.locator('.project-sidebar-footer')
        const rowBounds = (await row.boundingBox())!
        const centerY = gearBounds.y + gearBounds.height / 2
        expect(rowBounds.y + rowBounds.height - centerY).toBe(28)
        await row.click({ position: { x: rowBounds.width / 2, y: rowBounds.height / 2 } })
        expect(await gear.getAttribute('aria-expanded')).toBe('false')
        await page.mouse.move(0, 0)
        expect(await page.locator('.application-update-control').count()).toBe(0)
        expect(
          await page.evaluate(() => {
            const list = document.querySelector('.project-list')!.getBoundingClientRect()
            const footer = document
              .querySelector('.project-sidebar-footer')!
              .getBoundingClientRect()
            return list.bottom - footer.top
          })
        ).toBe(0)
        await page.screenshot({ path: join(output, `${theme}-unavailable.png`) })
        await page.reload()
        const about = page.getByRole('region', { name: theme === 'dark' ? 'About' : '关于' })
        const checkLabel = theme === 'dark' ? 'Check for updates' : '检查更新'
        const check = about.getByRole('button', { name: checkLabel })
        await about.getByRole('button', { name: checkLabel, disabled: false }).waitFor()
        expect(await page.locator('.application-update-control').count()).toBe(0)
        const [headingBounds, labelBounds, versionBounds, checkBounds] = await Promise.all([
          about.getByRole('heading', { name: packageJson.productName }).boundingBox(),
          about.getByRole('term').boundingBox(),
          about.getByText(packageJson.version, { exact: true }).boundingBox(),
          check.boundingBox()
        ])
        const versionRight = versionBounds!.x + versionBounds!.width
        expect((labelBounds!.x + versionRight) / 2).toBeCloseTo(
          headingBounds!.x + headingBounds!.width / 2,
          0
        )
        expect(checkBounds!.x - versionRight).toBeGreaterThanOrEqual(0)
        expect(checkBounds!.x - versionRight).toBeLessThanOrEqual(6)
        expect(checkBounds!.y + checkBounds!.height / 2).toBeCloseTo(
          versionBounds!.y + versionBounds!.height / 2,
          0
        )
        const glyph = check.locator('svg')
        const glyphAngle = () =>
          glyph.evaluate((icon: SVGSVGElement) => {
            const matrix = icon.getScreenCTM()!
            return Math.atan2(matrix.b, matrix.a)
          })
        const spinning = () =>
          glyph.evaluate((icon) =>
            icon
              .getAnimations()
              .some(
                (animation) =>
                  animation.playState === 'running' &&
                  animation.effect?.getTiming().iterations === Infinity
              )
          )
        const restingAngle = await glyphAngle()
        const settingsContent = page.getByRole('main')
        await settingsContent.screenshot({ path: join(output, `${theme}-about-centered.png`) })
        if (theme === 'dark') {
          await about.getByRole('link').focus()
          await page.keyboard.press('Shift+Tab')
        } else {
          await check.hover()
        }
        await page.getByRole('tooltip', { name: checkLabel, exact: true }).waitFor()
        expect(await spinning()).toBe(false)
        await glyph.evaluate(async (icon) => {
          await Promise.all(icon.getAnimations().map((animation) => animation.finished))
        })
        expect(await glyphAngle()).not.toBeCloseTo(restingAngle)
        await settingsContent.screenshot({ path: join(output, `${theme}-about-check.png`) })
        if (theme === 'dark') await page.keyboard.press('Enter')
        else await check.click()
        await about.getByRole('button', { name: checkLabel, disabled: true }).waitFor()
        expect(await spinning()).toBe(true)
        expect(await page.locator('.application-update-control').count()).toBe(0)
        finishCheck()
        const download = page.getByRole('button', {
          name: theme === 'dark' ? 'Download update' : '下载更新'
        })
        await download.waitFor()
        expect(await spinning()).toBe(false)
        expect(updater.downloadUpdate).not.toHaveBeenCalled()
        const downloadBounds = (await download.boundingBox())!
        expect(downloadBounds).toMatchObject({ width: 26, height: 26 })
        expect(downloadBounds.y + downloadBounds.height / 2).toBe(centerY)
        const right = downloadBounds.x + downloadBounds.width
        expect(rowBounds.x + rowBounds.width - right).toBe(4)
        expect(await gear.boundingBox()).toEqual(gearBounds)
        await row.screenshot({ path: join(output, `${theme}-available.png`) })
        const clip = {
          x: 0,
          y: rowBounds.y - 48,
          width: rowBounds.width + 2 * rowBounds.x,
          height: rowBounds.height + 48
        }
        const surface = (control: Locator) =>
          control.evaluate(async (button) => {
            await Promise.all(button.getAnimations().map((animation) => animation.finished))
            const style = getComputedStyle(button)
            return { color: style.backgroundColor, shadow: style.boxShadow }
          })
        const idle = { color: 'rgba(0, 0, 0, 0)', shadow: 'none' }
        expect(await surface(gear)).toEqual(idle)
        // Aim outside the SVG to exercise the button's full hit area.
        await gear.hover({ position: { x: 1, y: gearBounds.height / 2 } })
        const highlight = await surface(gear)
        expect(highlight.color).not.toBe(idle.color)
        expect(highlight.shadow).toBe('none')
        expect(await surface(download)).toEqual(idle)
        await page.screenshot({ path: join(output, `${theme}-settings-hover.png`), clip })
        await download.hover({ position: { x: 1, y: downloadBounds.height / 2 } })
        expect(await surface(download)).toEqual(highlight)
        expect(await surface(gear)).toEqual(idle)
        await page.screenshot({ path: join(output, `${theme}-download-hover.png`), clip })
        await row.hover({ position: { x: rowBounds.width / 2, y: rowBounds.height / 2 } })
        expect(await surface(download)).toEqual(idle)
        await download.focus()
        await page.keyboard.press('Enter')
        const retry = page.getByRole('button', {
          name: theme === 'dark' ? 'Update failed. Click to retry' : '更新失败，点击重试'
        })
        await retry.waitFor()
        expect(await retry.evaluate((element) => element === document.activeElement)).toBe(true)
        await page.keyboard.press('Enter')
        const progress = page.getByRole('progressbar')
        await progress.waitFor()
        expect(
          await progress.locator('..').evaluate((element) => element === document.activeElement)
        ).toBe(true)
        expect(updater.downloadUpdate).toHaveBeenCalledTimes(2)
        expect(updater.checkForUpdates).toHaveBeenCalledOnce()
        updater.emit('download-progress', { percent: 42 })
        await progress.getByText('42%', { exact: true }).waitFor()
        expect(await progress.getAttribute('aria-valuenow')).toBe('42')
        await page.waitForFunction(
          () =>
            document.querySelector('.application-update-control')!.getBoundingClientRect().width ===
            64
        )
        const geometry = await page.evaluate(() => {
          const list = document.querySelector('.project-list')!
          const footer = document.querySelector('.application-update-footer')!
          const control = document.querySelector('.application-update-control')!
          const bar = document.querySelector('.app-shell__statusbar')!.getBoundingClientRect()
          const footerBounds = footer.getBoundingClientRect()
          return {
            listBottom: list.getBoundingClientRect().bottom,
            footerTop: footer.getBoundingClientRect().top,
            controlTop: control.getBoundingClientRect().top,
            controlRight: control.getBoundingClientRect().right,
            controlHeight: control.getBoundingClientRect().height,
            reservedHeight: innerHeight - list.getBoundingClientRect().bottom,
            listPaddingBottom: parseFloat(getComputedStyle(list).paddingBottom),
            footerHeight: footerBounds.height,
            barHeight: bar.height,
            footerCenter: footerBounds.y + footerBounds.height / 2,
            barCenter: bar.y + bar.height / 2,
            scrolls: list.scrollHeight > list.clientHeight
          }
        })
        expect(geometry.scrolls).toBe(true)
        expect(geometry.controlRight).toBe(right)
        expect(await gear.boundingBox()).toEqual(gearBounds)
        expect(geometry.listBottom).toBeLessThanOrEqual(geometry.footerTop)
        expect(geometry.controlTop - geometry.listBottom).toBeGreaterThanOrEqual(12)
        expect(geometry.reservedHeight).toBeGreaterThanOrEqual(48)
        expect(geometry.listPaddingBottom).toBe(6)
        expect(geometry.footerHeight).toBe(geometry.barHeight)
        expect(geometry.controlHeight).toBe(18)
        expect(geometry.controlTop + geometry.controlHeight / 2).toBe(geometry.barCenter)
        expect(Math.abs(geometry.footerCenter - geometry.barCenter)).toBeLessThanOrEqual(1)
        await page.screenshot({ path: join(output, `${theme}-download.png`) })
        const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
        await page.screenshot({
          path: join(output, `${theme}-bottom-alignment.png`),
          clip: { x: 0, y: viewport.height - 100, width: viewport.width, height: 100 }
        })
        await page
          .locator('.application-update-footer')
          .screenshot({ path: join(output, `${theme}-download-control.png`) })
        updater.emit('update-downloaded', { version: '0.2.0' })
        const dialog = page.getByRole('alertdialog')
        await dialog.waitFor({ state: 'visible' })
        const later = dialog.getByRole('button', { name: theme === 'dark' ? 'Later' : '稍后' })
        await later.focus()
        for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
          await page.keyboard.press(`${platform === 'mac' ? 'Meta' : 'Alt'}+${key}`)
        }
        for (const key of ['t', ',']) {
          await page.keyboard.press(`${platform === 'mac' ? 'Meta' : 'Control'}+${key}`)
        }
        expect(
          await page.evaluate(() => (window as UpdateFixtureWindow).applicationShortcutCalls)
        ).toBe(0)
        // Reduced motion must keep the same final position and keyboard behavior.
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.waitForFunction(() => {
          const dialog = document.querySelector('[role="alertdialog"]')!
          const bounds = dialog.getBoundingClientRect()
          return (
            ['none', 'blur(0px)'].includes(getComputedStyle(dialog).filter) &&
            getComputedStyle(dialog).opacity === '1' &&
            Math.abs(bounds.x + bounds.width / 2 - innerWidth / 2) < 2 &&
            Math.abs(bounds.y + bounds.height / 2 - innerHeight / 2) < 2
          )
        })
        await page.screenshot({ path: join(output, `${theme}-confirm.png`) })
        await later.click()
        await dialog.waitFor({ state: 'hidden' })
        expect(updater.quitAndInstall).not.toHaveBeenCalled()
        readUpdate.mockRejectedValueOnce(new Error('initial snapshot unavailable'))
        await page.reload()
        await about.getByRole('button', { name: checkLabel, disabled: false }).waitFor()
        expect(await page.locator('.application-update-control').count()).toBe(0)
        await check.click()
        await vi.waitFor(() => expect(claimPrompt).toHaveBeenCalledTimes(2))
        await page.waitForFunction(
          () => (window as UpdateFixtureWindow).promptChecksCompleted === 1
        )
        expect(await dialog.count()).toBe(0)
        await page.keyboard.press(`${platform === 'mac' ? 'Meta' : 'Alt'}+ArrowRight`)
        expect(
          await page.evaluate(() => (window as UpdateFixtureWindow).applicationShortcutCalls)
        ).toBe(1)
        await page
          .getByRole('button', {
            name: theme === 'dark' ? 'Restart and update' : '重启并更新',
            exact: true
          })
          .click()
        await dialog.waitFor({ state: 'visible' })
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
        await application.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]!.setContentSize(420, 480)
        )
        await page
          .getByRole('button', {
            name: theme === 'dark' ? 'Restart and update' : '重启并更新',
            exact: true
          })
          .click()
        await dialog.waitFor({ state: 'visible' })
        await page.waitForFunction(() => {
          const dialog = document.querySelector('[role="alertdialog"]')!
          return (
            ['none', 'blur(0px)'].includes(getComputedStyle(dialog).filter) &&
            getComputedStyle(dialog).opacity === '1'
          )
        })
        const bounds = await dialog.boundingBox()
        // Native window frame extents can make the real viewport larger than requested.
        const narrowViewport = await page.evaluate(() => ({
          width: innerWidth,
          height: innerHeight
        }))
        expect(bounds!.x).toBeGreaterThanOrEqual(15)
        expect(bounds!.y).toBeGreaterThanOrEqual(15)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(narrowViewport.width - 15)
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(narrowViewport.height - 15)
        await page.screenshot({ path: join(output, `${theme}-narrow.png`) })
        await dialog.locator('[data-update-install]').click()
        await vi.waitFor(() =>
          expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true)
        )
        expect(errors).toEqual([])
      } finally {
        updateService.dispose()
        try {
          await application.close()
        } finally {
          await rm(directory, { recursive: true, force: true })
        }
      }
    },
    40_000
  )
})
