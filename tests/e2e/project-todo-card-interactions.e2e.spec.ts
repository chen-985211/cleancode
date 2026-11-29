// @vitest-environment node
import { electronScenarioTimeoutMs } from '../support/e2eWorkbench'
import { captureTodoWithReferences, startProjectTodoScenario } from '../support/projectTodoE2e'

it(
  'collapses only from the left strip while the circle, title, content and drawer edge keep their actions',
  async () => {
    const { page } = await startProjectTodoScenario()
    await captureTodoWithReferences(page)
    const row = page.locator('.todo-list-entry .todo-row')
    const title = row.locator('.todo-title')
    const handle = page.getByRole('separator', { name: '调整清单宽度' })
    const bounds = (await handle.boundingBox())!
    const width = Number(await handle.getAttribute('aria-valuenow'))
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await page.mouse.down()
    await page.mouse.move(bounds.x + 40, bounds.y + bounds.height / 2, { steps: 5 })
    await page.mouse.up()
    expect(Number(await handle.getAttribute('aria-valuenow'))).toBeLessThan(width)
    expect(await title.getAttribute('aria-expanded')).toBe('true')
    const card = (await row.boundingBox())!
    await page.mouse.click(card.x + card.width + 5, card.y + 35)
    expect(await title.getAttribute('aria-expanded')).toBe('true')
    const link = row.getByRole('link')
    await link.hover()
    await row.getByRole('button', { name: '编辑链接' }).click()
    await row
      .getByRole('textbox', { name: '链接地址' })
      .fill('https://example.org/changed?x=1#detail')
    await row.getByRole('button', { name: '保存链接' }).click()
    expect(await link.getAttribute('href')).toBe('https://example.org/changed?x=1#detail')
    await row.locator('.todo-dot').click()
    expect(await row.getAttribute('data-status')).toBe('active')
    expect(await title.getAttribute('aria-expanded')).toBe('true')
    const dot = (await row.locator('.todo-dot').boundingBox())!
    await page.mouse.click(dot.x + dot.width / 2, dot.y + dot.height + 2)
    expect(await row.getAttribute('data-status')).toBe('active')
    await row.locator('.todo-title[aria-expanded="false"]').waitFor()
    await title.click()
    // At the height of the circle, the space on its left belongs to the strip.
    await row.click({ position: { x: 5, y: 24 } })
    await row.locator('.todo-title[aria-expanded="false"]').waitFor()
    await title.click()
    // The vertical strip under the status circle in the reported screenshot.
    await row.click({ position: { x: 20, y: 55 } })
    await row.locator('.todo-title[aria-expanded="false"]').waitFor()
    await title.click()
    const field = row.getByRole('textbox', { name: '待办内容' })
    await field.fill('短标题')
    const right = (await row.boundingBox())!.width - 55
    await row.click({ position: { x: right, y: 24 } })
    expect(await title.getAttribute('aria-expanded')).toBe('true')
    expect(await field.evaluate((input) => input === document.activeElement)).toBe(true)
    await field.press('Escape')
    await row.click({ position: { x: right, y: 24 } })
    expect(await field.evaluate((input) => input === document.activeElement)).toBe(true)
    const expanded = (await row.boundingBox())!
    await row.click({ position: { x: expanded.width - 4, y: expanded.height / 2 } })
    expect(await title.getAttribute('aria-expanded')).toBe('true')
    // The left strip reaches the bottom of the card.
    await row.click({ position: { x: 12, y: expanded.height - 8 } })
    await row.locator('.todo-title[aria-expanded="false"]').waitFor()
    await title.click()
    await field.fill('回车保存')
    await field.press('Enter')
    await row.locator('.todo-title[aria-expanded="false"]:focus').waitFor()
    expect(await title.innerText()).toBe('回车保存')
  },
  electronScenarioTimeoutMs
)

it(
  'drops rows within a group, keeps cross-group drops inert and restores the order after restart',
  async () => {
    const { page, restart } = await startProjectTodoScenario()
    await page.getByRole('button', { name: '打开待办清单' }).click()
    await page.getByRole('button', { name: '记一条' }).click()
    const editor = page.getByRole('textbox', { name: '待办内容' })
    for (const label of ['一', '二', '三', '进行中条目']) {
      await editor.fill(label)
      await editor.press('Enter')
    }
    await editor.press('Escape')
    await page.getByRole('button', { name: '进行中条目，当前待办，改为进行中' }).click()
    const rows = page.locator('.todo-list-entry .todo-row')
    const settle = () =>
      page.locator('.todo-scroll').evaluate(async (list) => {
        await Promise.allSettled(
          list.getAnimations({ subtree: true }).map((motion) => motion.finished)
        )
      })
    const target = (text: string) =>
      rows.filter({ has: page.getByRole('button', { name: text, exact: true }) })
    const drag = (from: string, to: string) =>
      target(from)
        .locator('.todo-title')
        .dragTo(target(to), {
          targetPosition: { x: 45, y: 5 },
          steps: 12
        })
    await settle()
    await drag('一', '三')
    await page.waitForFunction(
      () => document.querySelector('.todo-list-entry .todo-caption')?.textContent === '一'
    )
    await settle()
    await drag('二', '进行中条目')
    const titles = rows.locator('.todo-caption')
    expect(await titles.allTextContents()).toEqual(['一', '三', '二', '进行中条目'])
    await target('二').locator('.todo-title').click()
    await editor.press('Escape')
    await settle()
    const source = target('二')
    await source.getByRole('button', { name: '收起待办「二」' }).dragTo(target('三'), {
      sourcePosition: { x: 18, y: 52 },
      targetPosition: { x: 45, y: 5 },
      steps: 12
    })
    expect(await source.locator('.todo-title').getAttribute('aria-expanded')).toBe('true')
    expect(await titles.allTextContents()).toEqual(['一', '二', '三', '进行中条目'])
    const reopened = (await restart()).page
    await reopened.getByRole('button', { name: '打开待办清单' }).click()
    await reopened.getByRole('button', { name: '进行中条目', exact: true }).waitFor()
    expect(await reopened.locator('.todo-list-entry .todo-caption').allTextContents()).toEqual([
      '一',
      '二',
      '三',
      '进行中条目'
    ])
  },
  electronScenarioTimeoutMs
)
