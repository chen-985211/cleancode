import type {} from '../../../fixtures/presentation/projectTodos'
import { assertElectronRunsInBackground } from '../../../support/e2eWorkbench'
import { setElectronContentSize } from '../../../support/e2eWindow'
import { useElectronComponentWindow } from '../../../support/electronComponentWindow'
import { captureTodoWithReferences } from '../../../support/projectTodoE2e'

const host = useElectronComponentWindow(
  { CLEANCODE_RASTER_WINDOW_MODE: undefined },
  {
    directory: 'test-results/todo-drawer',
    scope: 'Production drawer with in-memory to-do rows and image storage.'
  }
)
beforeAll(() => assertElectronRunsInBackground(host.application))

async function mount(input: Parameters<Window['mountProjectTodos']>[0] = {}) {
  const { page } = host
  await setElectronContentSize(host.application, { width: 1200, height: 780 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
  await page.goto(host.baseUrl + 'tests/fixtures/presentation/projectTodos.html')
  await page.waitForFunction(() => !!window.mountProjectTodos)
  await page.evaluate((seed) => window.mountProjectTodos(seed), input)
  return page
}

it.each([
  {
    locale: 'zh-CN',
    theme: 'light',
    width: 1200,
    todoCount: 12,
    open: '打开待办清单',
    active: '进行中 1 项',
    done: '已完成 2 项'
  },
  {
    locale: 'en',
    theme: 'dark',
    width: 460,
    todoCount: 108,
    open: 'Open to-do list',
    active: 'In progress: 1',
    done: 'Completed: 2'
  }
] as const)(
  'centers counts in solid status squares in the $theme drawer',
  async ({ locale, theme, width, todoCount, open, active, done }) => {
    const page = await mount({
      locale,
      rows: [
        ...Array.from({ length: todoCount }, (_, i) => ({
          text: `Task ${i + 1}`,
          status: 'todo' as const
        })),
        { text: 'In review', status: 'active' },
        { text: 'First release', status: 'done' },
        { text: 'Second release', status: 'done' }
      ]
    })
    await setElectronContentSize(host.application, { width, height: 780 })
    await page.emulateMedia({ colorScheme: theme })
    await page.locator(`html[data-theme="${theme}"]`).waitFor()
    await page.getByRole('button', { name: open }).click()
    const drawer = page.locator('#project-todo-drawer[data-surface-motion-state="open"]')
    const header = drawer.locator('.todo-drawer-header')
    const summary = header.getByRole('list')
    await summary.waitFor()

    const counts = summary.getByRole('listitem')
    expect(await counts.allTextContents()).toEqual([String(todoCount), '1', '2'])
    const palette = await header.evaluate((element) => {
      const swatch = document.createElement('span')
      element.append(swatch)
      const fills = ['base', 'active', 'done'].map((state) => {
        swatch.style.backgroundColor = `var(--cc-todo-count-${state})`
        return getComputedStyle(swatch).backgroundColor
      })
      swatch.remove()
      return { fills, ink: getComputedStyle(element).color }
    })
    const badges = await counts.evaluateAll((items) =>
      items.map((item) => {
        const style = getComputedStyle(item)
        const box = item.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(item)
        const text = range.getBoundingClientRect()
        return {
          fill: style.backgroundColor,
          ink: style.color,
          image: style.backgroundImage,
          square: box.width === box.height,
          textFits: text.width < box.width && text.height < box.height,
          offsetX: text.left - box.left + (text.width - box.width) / 2,
          offsetY: text.top - box.top + (text.height - box.height) / 2
        }
      })
    )
    const fills = badges.map((badge) => badge.fill)
    expect(fills).toEqual(palette.fills)
    expect(new Set(fills).size).toBe(3)
    expect(badges.map((badge) => badge.square)).toEqual([todoCount < 100, true, true])
    for (const badge of badges) {
      expect(badge.ink).toBe(palette.ink)
      expect(badge).toMatchObject({ image: 'none', textFits: true })
      expect(Math.abs(badge.offsetX)).toBeLessThanOrEqual(1)
      expect(Math.abs(badge.offsetY)).toBeLessThanOrEqual(1)
    }

    const group = (await summary.boundingBox())!
    const toggle = (await header.locator('.todo-completed-toggle').boundingBox())!
    const capture = (await drawer.locator('.todo-new').boundingBox())!
    expect(Math.abs(group.x - capture.x)).toBeLessThanOrEqual(1)
    expect(group.x + group.width).toBeLessThan(toggle.x)
    expect(Math.abs(group.y + group.height / 2 - toggle.y - toggle.height / 2)).toBeLessThanOrEqual(
      1
    )
    await header.screenshot({ path: `test-results/todo-drawer/status-squares-${theme}.png` })

    await summary.getByRole('listitem', { name: active }).hover()
    await page.getByRole('tooltip', { name: active }).waitFor()
    await header.locator('.todo-close').hover()
    await header.locator('.todo-close').press('Shift+Tab')
    await page.getByRole('tooltip', { name: done }).waitFor()
  },
  30_000
)

it('animates opening and closing a saved row for both motion preferences', async () => {
  const page = await mount()
  await page.getByRole('button', { name: '打开待办清单' }).click()
  await page.getByRole('button', { name: '记一条' }).click()
  const editor = page.getByRole('textbox', { name: '待办内容' })
  await editor.fill('检查展开动效')
  await editor.press('Enter')
  await editor.press('Escape')
  const savedTitle = page.getByRole('button', { name: '检查展开动效', exact: true })
  for (const preference of ['reduce', 'no-preference'] as const) {
    await page.emulateMedia({ reducedMotion: preference })
    await page.waitForFunction(
      (value) => matchMedia('(prefers-reduced-motion: ' + value + ')').matches,
      preference
    )
    for (const opening of [true, false]) {
      if (!opening) await editor.press('Escape')
      const motion = await savedTitle.evaluate(async (button, open) => {
        const detail = document.getElementById(button.getAttribute('aria-controls')!)!
        const height = () => detail.getBoundingClientRect().height
        const start = height()
        if (!(button instanceof HTMLButtonElement)) throw new Error('Expected a to-do button')
        if (open) button.click()
        else button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        await new Promise(requestAnimationFrame)
        const reveal = detail
          .getAnimations()
          .find(
            (animation) =>
              animation instanceof CSSTransition &&
              animation.transitionProperty === 'grid-template-rows'
          )
        if (!reveal) throw new Error('Missing to-do disclosure transition')
        const duration = Number(reveal.effect!.getTiming().duration)
        reveal.pause()
        reveal.currentTime = duration / 2
        const middle = height()
        reveal.finish()
        return { start, middle, end: height() }
      }, opening)
      expect(motion.end > motion.start).toBe(opening)
      expect(motion.middle).toBeGreaterThan(Math.min(motion.start, motion.end))
      expect(motion.middle).toBeLessThan(Math.max(motion.start, motion.end))
    }
  }
}, 30_000)

it('places the caret under the pointer and preserves attachment geometry while editing', async () => {
  const page = await mount()
  await captureTodoWithReferences(page)
  const savedTitle = page.getByRole('button', { name: '调整筛选栏', exact: true })
  await savedTitle.press('Escape')
  await savedTitle.evaluate(async (button) => {
    const row = button.closest('.todo-row')!
    await Promise.allSettled(
      row.getAnimations({ subtree: true }).map((animation) => animation.finished)
    )
  })
  const editor = page.getByRole('textbox', { name: '待办内容' })
  const point = await savedTitle.locator('.todo-caption').evaluate((caption) => {
    const range = document.createRange()
    range.setStart(caption.firstChild!, 2)
    range.collapse(true)
    const box = range.getBoundingClientRect()
    return { x: box.x, y: box.y + box.height / 2, cursor: getComputedStyle(caption).cursor }
  })
  await page.mouse.click(point.x, point.y)
  expect.soft(point.cursor).toBe('text')
  expect(await editor.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(2)
  await page.mouse.move(8, 8)
  expect(await editor.evaluate((el) => el === document.activeElement)).toBe(true)
  expect(
    await page.locator('.todo-expanded').evaluate((el) => getComputedStyle(el).boxShadow)
  ).not.toBe('none')
  const address = page.getByRole('link', { name: /example.org/ })
  await page.getByRole('textbox', { name: '备注' }).click()
  await editor.dblclick()
  expect(await editor.evaluate((el) => el === document.activeElement)).toBe(true)
  await editor.press('Escape')
  expect(await savedTitle.getAttribute('aria-expanded')).toBe('true')
  expect(await savedTitle.evaluate((el) => el === document.activeElement)).toBe(true)
  await savedTitle.press('Tab')
  const thumbnail = page.getByRole('button', { name: '放大查看截图' })
  expect(await thumbnail.evaluate((el) => el === document.activeElement)).toBe(true)
  await thumbnail.press('Tab')
  expect(await address.evaluate((el) => el === document.activeElement)).toBe(true)
  const expandedRow = page.locator('.todo-expanded')
  const settle = () =>
    expandedRow.evaluate(async (row) => {
      await Promise.allSettled(
        row.getAnimations({ subtree: true }).map((animation) => animation.finished)
      )
    })
  await settle()
  const sizes = await expandedRow.evaluateHandle((row) => {
    const elements = [
      row,
      ...row.querySelectorAll(
        '.todo-title-slot, .todo-note-slot, .todo-link-row a, .todo-thumbnail'
      )
    ]
    const initial = elements.map((el) => el.getBoundingClientRect())
    const changed = new Set<string>()
    const observer = new ResizeObserver(() => {
      elements.forEach((el, i) => {
        const bounds = el.getBoundingClientRect()
        if (bounds.width !== initial[i].width || bounds.height !== initial[i].height)
          changed.add(el.className)
      })
    })
    elements.forEach((el) => observer.observe(el))
    return { changed, observer }
  })
  await savedTitle.click()
  expect(await editor.evaluate((el) => el === document.activeElement)).toBe(true)
  await settle()
  await editor.press('Escape')
  await settle()
  expect(
    await sizes.evaluate(({ changed, observer }) => {
      observer.disconnect()
      return [...changed]
    })
  ).toEqual([])
  await sizes.dispose()
  await savedTitle.press('F2')
  await editor.fill('调整筛选栏宽度')
  await editor.press('Escape')
  const renamed = page.getByRole('button', { name: '调整筛选栏宽度', exact: true })
  await renamed.press('Escape')
  expect(await renamed.getAttribute('aria-expanded')).toBe('false')
  expect(await page.getByRole('img', { name: '粘贴的截图' }).count()).toBe(0)
}, 30_000)

it('keeps in-flight entries continuous, shows status feedback at the source and restores the reading position when reopened', async () => {
  const rows = Array.from({ length: 15 }, (_, i) => ({
    text: '待复查 ' + i,
    status: 'todo' as const
  }))
  const page = await mount({ rows })
  const open = page.locator('.todo-opener')
  await open.click()
  await page.getByRole('button', { name: '记一条' }).click()
  const title = page.getByRole('textbox', { name: '待办内容' })
  const drawer = page.locator('#project-todo-drawer')
  const settle = () =>
    drawer.evaluate(async (el) => {
      await Promise.allSettled(
        el.getAnimations({ subtree: true }).map((animation) => animation.finished)
      )
    })
  await title.fill('连续录入一')
  await settle()
  const held = await title.evaluateHandle(async (input) => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await Promise.resolve()
    const list = document.querySelector('#project-todo-drawer')!
    const row = Array.from(list.querySelectorAll('.todo-title')).find(
      (el) => el.textContent === '连续录入一'
    )!
    const inFlight = list.getAnimations({ subtree: true }).filter((a) => a.playState === 'running')
    for (const animation of inFlight) {
      animation.pause()
      animation.currentTime = Number(animation.effect!.getTiming().duration) * 0.3
    }
    return { row, inFlight }
  })
  await title.fill('连续录入二')
  const handoff = await held.evaluate(async ({ row, inFlight }) => {
    const input = document.activeElement
    if (!(input instanceof HTMLTextAreaElement))
      throw new Error('Expected an active capture editor')
    const before = row.getBoundingClientRect().top
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await Promise.resolve()
    const after = row.getBoundingClientRect().top
    for (const animation of inFlight) if (animation.playState === 'paused') animation.play()
    return { before, after, count: inFlight.length }
  })
  await held.dispose()
  expect(handoff.count).toBeGreaterThan(0)
  expect(Math.abs(handoff.after - handoff.before)).toBeLessThan(1)
  await settle()
  expect(
    await page
      .getByRole('button', { name: '连续录入一', exact: true })
      .getAttribute('aria-expanded')
  ).toBe('false')
  await title.press('Escape')
  await settle()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const countMotion = () =>
    page
      .locator('.todo-count')
      .last()
      .evaluate((element) => {
        const style = getComputedStyle(element)
        return { name: style.animationName, duration: Number.parseFloat(style.animationDuration) }
      })
  const withSystemReduction = await countMotion()
  expect(withSystemReduction.name).toBe('todo-count-in')
  expect(withSystemReduction.duration).toBeGreaterThan(0.01)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  expect(await countMotion()).toEqual(withSystemReduction)
  const source = page.getByRole('button', { name: '待复查 14，当前待办，改为进行中' })
  const feedback = await source.evaluate(async (button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('Expected the status button')
    const y = button.getBoundingClientRect().top
    const id = button.getAttribute('data-todo-status')
    button.click()
    await Promise.resolve()
    const changed = document.querySelector('[data-todo-status="' + id + '"]')!
    return {
      y,
      changedY: changed.getBoundingClientRect().top,
      label: changed.getAttribute('aria-label')
    }
  })
  expect(feedback.label).toContain('当前进行中')
  expect(Math.abs(feedback.y - feedback.changedY)).toBeLessThan(1)
  await settle()
  await page.getByRole('button', { name: '待复查 13', exact: true }).press('F2')
  await title.evaluate(async (field) => {
    const canvas = document.createElement('canvas')
    canvas.width = 600
    canvas.height = 300
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((image) => resolve(image!)))
    const clipboard = new DataTransfer()
    clipboard.items.add(new File([blob], 'canvas.png', { type: blob.type }))
    field.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true })
    )
  })
  await page
    .getByRole('img', { name: '粘贴的截图' })
    .evaluate((el) => (el as HTMLImageElement).decode())
  await title.press('Escape')
  const read = page.getByRole('button', { name: '待复查 1', exact: true })
  await read.click()
  await settle()
  expect(await drawer.locator('.todo-expanded').count()).toBe(1)
  expect(await title.inputValue()).toBe('待复查 1')
  expect(
    await page.getByRole('button', { name: '待复查 13', exact: true }).getAttribute('aria-expanded')
  ).toBe('false')
  expect(await drawer.locator('.todo-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  const readingY = await title.evaluate((el) => el.getBoundingClientRect().top)
  await drawer.screenshot({ path: 'test-results/todo-inline-edit/switching-rows.png' })
  await drawer.locator('.todo-close').click()
  await drawer.waitFor({ state: 'detached' })
  await open.click()
  await drawer.locator('.todo-scroll').waitFor()
  expect(await read.getAttribute('aria-expanded')).toBe('true')
  expect(await read.evaluate((el) => el.getBoundingClientRect().top)).toBeCloseTo(readingY, 0)
}, 30_000)

it('uses the full drawer and holds the same row still across status boundaries', async () => {
  const history = Array.from({ length: 22 }, (_, i) => ({
    text: '完成记录 ' + (i + 1),
    status: 'done' as const
  }))
  const pending = ['3434', '4434', '1111'].map((text) => ({ text, status: 'todo' as const }))
  const page = await mount({ rows: [...pending, ...history] })
  await page.getByRole('button', { name: '打开待办清单' }).click()
  const drawer = page.locator('#project-todo-drawer[data-surface-motion-state="open"]')
  await drawer.waitFor()
  const list = drawer.locator('.todo-scroll')
  const boundary = page.getByRole('button', { name: /^3434，当前/ })
  await boundary.waitFor()
  const size = await list.evaluate((el) => ({
    unused:
      el.closest('#project-todo-drawer')!.getBoundingClientRect().bottom -
      el.getBoundingClientRect().bottom,
    overflow: el.scrollHeight - el.clientHeight
  }))
  expect.soft(size.unused).toBeLessThanOrEqual(1)
  expect(size.overflow).toBeGreaterThan(0)
  const firstRow = list.locator('.todo-row').first()
  const rowSize = () =>
    firstRow.evaluate((el) => {
      const { width, height } = el.getBoundingClientRect()
      return { width, height }
    })
  const shownSize = await rowSize()
  await drawer.getByRole('button', { name: '隐藏已完成' }).click()
  expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
  expect(await rowSize()).toEqual(shownSize)
  await drawer.getByRole('button', { name: '显示已完成' }).click()
  expect(await rowSize()).toEqual(shownSize)
  for (const state of ['进行中', '已完成']) {
    const result = await boundary.evaluate(async (button) => {
      const start = button.getBoundingClientRect().top
      const id = button.getAttribute('data-todo-status')
      ;(button as HTMLButtonElement).click()
      await Promise.resolve()
      const target = document.querySelector('[data-todo-status="' + id + '"]')!
      const row = target.closest('.todo-row')!
      const motions = row
        .getAnimations()
        .filter((motion) =>
          (motion.effect as KeyframeEffect).getKeyframes().some((frame) => 'translate' in frame)
        )
      await Promise.allSettled(motions.map((motion) => motion.finished))
      return {
        delta: target.getBoundingClientRect().top - start,
        moves: motions.length,
        label: target.getAttribute('aria-label')
      }
    })
    expect(result.label).toContain('当前' + state)
    expect.soft(result.moves).toBe(0)
    expect.soft(Math.abs(result.delta)).toBeLessThan(1)
  }
  // The first click moves 1111 behind 4434. A second click changes the
  // circle to done but leaves the destination at that very same slot.
  const interrupted = await page
    .getByRole('button', { name: /^1111，当前/ })
    .evaluate(async (button) => {
      const id = button.getAttribute('data-todo-status')
      const status = () =>
        document.querySelector<HTMLButtonElement>('[data-todo-status="' + id + '"]')!
      const travel = () =>
        status()
          .closest('.todo-row')!
          .getAnimations()
          .find((a) =>
            (a.effect as KeyframeEffect).getKeyframes().some((frame) => 'translate' in frame)
          )
      status().click()
      await Promise.resolve()
      const motion = travel()
      if (!motion) throw new Error('Expected the first status change to move the row')
      motion.pause()
      const timing = motion.effect!.getTiming()
      motion.currentTime = timing.delay! + Number(timing.duration) / 3
      const before = status().getBoundingClientRect().top
      status().click()
      await Promise.resolve()
      const after = status().getBoundingClientRect().top
      const continued = travel() === motion
      travel()?.finish()
      return { continued, delta: after - before, label: status().getAttribute('aria-label') }
    })
  expect(interrupted.label).toContain('当前已完成')
  expect.soft(interrupted.continued).toBe(true)
  expect.soft(Math.abs(interrupted.delta)).toBeLessThan(1)
  expect((await list.locator('.todo-title').allTextContents()).slice(0, 3)).toEqual([
    '4434',
    '1111',
    '3434'
  ])
  await list.hover()
  await page.mouse.wheel(0, await list.evaluate((el) => el.scrollHeight))
  await page.waitForFunction(() => {
    const el = document.querySelector('.todo-scroll')!
    return el.scrollHeight - el.clientHeight - el.scrollTop < 1
  })
  const last = await list.evaluate((el) => {
    const row = el.querySelectorAll('.todo-row')
    const bounds = row[row.length - 1].getBoundingClientRect()
    const viewport = el.getBoundingClientRect()
    return { top: bounds.top - viewport.top, bottom: viewport.bottom - bounds.bottom }
  })
  expect(last.top).toBeGreaterThanOrEqual(0)
  expect(last.bottom).toBeGreaterThanOrEqual(0)
  expect(last.bottom).toBeLessThanOrEqual(20)
}, 30_000)

it('previews a screenshot within the window and returns to the same scrolled editor', async () => {
  const rows = Array.from({ length: 24 }, (_, i) => ({
    text: '检查截图 ' + (i + 1),
    status: 'todo' as const
  }))
  const page = await mount({ rows })
  await page.getByRole('button', { name: '打开待办清单' }).click()
  const title = page.getByRole('textbox', { name: '待办内容' })
  await page.getByRole('button', { name: '检查截图 2', exact: true }).click()
  const screenshot = await page.screenshot()
  await title.evaluate((el, png) => {
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
    const data = new DataTransfer()
    data.items.add(new File([bytes], 'workspace.png', { type: 'image/png' }))
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: data }))
  }, screenshot.toString('base64'))

  await page.locator('.todo-expanded .todo-thumbnail').scrollIntoViewIfNeeded()
  const thumbnail = page.getByRole('button', { name: '放大查看截图' })
  const dialog = page.getByRole('dialog', { name: '截图预览' })
  const close = dialog.getByRole('button', { name: '关闭预览' })
  const scroll = page.locator('.todo-scroll')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.locator('html[data-theme="' + colorScheme + '"]').waitFor()
    if (colorScheme === 'dark') {
      await host.application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.setContentSize(960, 640)
      )
    }
    await thumbnail.scrollIntoViewIfNeeded()
    const thumbnailBounds = (await thumbnail.boundingBox())!
    // Both pointer and keyboard activation dispatch a click after any scroll into view.
    const opening = await scroll.evaluateHandle((el) => {
      const position = { scrollTop: 0 }
      el.addEventListener(
        'click',
        () => {
          position.scrollTop = el.scrollTop
        },
        { capture: true, once: true }
      )
      return position
    })
    if (colorScheme === 'light') await thumbnail.click()
    else await thumbnail.press('Enter')
    await dialog.waitFor()
    const { scrollTop } = await opening.jsonValue()
    await opening.dispose()
    expect(scrollTop).toBeGreaterThan(0)
    const image = dialog.getByRole('img')
    const aspect = await image.evaluate(async (el: HTMLImageElement) => {
      await el.decode()
      return el.naturalWidth / el.naturalHeight
    })
    const box = (await image.boundingBox())!
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    expect(box.width / box.height).toBeCloseTo(aspect, 2)
    expect(box.width).toBeGreaterThan(thumbnailBounds.width)
    expect(box.x).toBeGreaterThan(0)
    expect(box.y).toBeGreaterThan(0)
    expect(box.x + box.width / 2).toBeCloseTo(viewport.width / 2, 0)
    expect(box.y + box.height / 2).toBeCloseTo(viewport.height / 2, 0)
    await page.keyboard.press('Tab')
    expect(await close.evaluate((el) => el === document.activeElement)).toBe(true)
    await page.screenshot({ path: 'test-results/todo-image-preview/' + colorScheme + '.png' })
    if (colorScheme === 'light') await page.keyboard.press('Escape')
    else await dialog.click({ position: { x: 8, y: 80 } })
    await dialog.waitFor({ state: 'detached' })
    await thumbnail.and(page.locator(':focus')).waitFor()
    expect(await scroll.evaluate((el) => el.scrollTop)).toBe(scrollTop)
    expect(await title.inputValue()).toBe('检查截图 2')
  }
  await page.getByRole('button', { name: '移除截图' }).click()
  expect(await dialog.count()).toBe(0)
  expect(await thumbnail.count()).toBe(0)
}, 30_000)

it('opens the selected screenshot and pages through the same draft with the keyboard and buttons', async () => {
  const page = await mount({ locale: 'en' })
  await page.getByRole('button', { name: 'Open to-do list' }).click()
  await page.getByRole('button', { name: 'Add a to-do' }).click()
  const title = page.getByRole('textbox', { name: 'To-do text' })
  await title.fill('Review both captures')
  await title.evaluate(async (el) => {
    const data = new DataTransfer()
    for (const [width, height] of [
      [1200, 460],
      [460, 1200]
    ]) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#f4f4f2'
      ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = '#243044'
      ctx.font = '32px sans-serif'
      ctx.fillText(width + ' × ' + height, 24, 60)
      const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!)))
      data.items.add(new File([png], width + '.png', { type: png.type }))
    }
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data })
    )
  })

  const thumbnails = page.getByRole('button', { name: 'Enlarge screenshot' })
  const opener = thumbnails.nth(1)
  const dialog = page.getByRole('dialog', { name: 'Screenshot preview' })
  const previous = dialog.getByRole('button', { name: 'Previous image' })
  const next = dialog.getByRole('button', { name: 'Next image' })
  await opener.click()
  await dialog.getByText('2 of 2').waitFor()
  const image = dialog.getByRole('img')
  await page.keyboard.press('ArrowRight')
  await dialog.getByText('1 of 2').waitFor()
  expect(
    await image.evaluate(async (el: HTMLImageElement) => {
      await el.decode()
      return el.naturalWidth
    })
  ).toBe(1200)
  await host.application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.setContentSize(960, 640)
  )
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.locator('html[data-theme="' + colorScheme + '"]').waitFor()
    await previous.click()
    await dialog.getByText('2 of 2').waitFor()
    await next.click()
    await dialog.getByText('1 of 2').waitFor()
    const box = (await image.boundingBox())!
    const left = (await previous.boundingBox())!
    const right = (await next.boundingBox())!
    expect(left.x + left.width).toBeLessThan(box.x)
    expect(right.x).toBeGreaterThan(box.x + box.width)
    await page.screenshot({
      path: 'test-results/todo-image-preview/gallery-' + colorScheme + '.png'
    })
  }
  await page.keyboard.press('Escape')
  await opener.and(page.locator(':focus')).waitFor()
  expect(await title.inputValue()).toBe('Review both captures')
}, 30_000)
