import type { Page } from 'playwright'

import { pollUntilState } from './e2ePolling'
import { waitForWorkspaceInteractive } from './e2eSurfaceIsolation'

export async function selectTheme(page: Page, theme: 'dark' | 'light'): Promise<void> {
  await page.getByRole('button', { name: '主题设置' }).click()
  await page.getByText(theme === 'light' ? '浅色' : '深色', { exact: true }).click()
  await page.waitForFunction(
    (expectedTheme) => document.documentElement.dataset.theme === expectedTheme,
    theme
  )
  await page.getByRole('button', { name: '关闭主题设置' }).click()
  await page.locator('.theme-settings-backdrop').waitFor({ state: 'detached' })
  await waitForWorkspaceInteractive(page)
}

export async function waitForQuickExecutionVisualToSettle(page: Page): Promise<void> {
  await page.locator('[data-quick-execution-bar]').evaluate(async (bar) => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
    await Promise.allSettled(
      bar.getAnimations({ subtree: true }).map((animation) => animation.finished)
    )
  })
}

export function readQuickExecutionFocusGeometry(page: Page, ids: readonly string[]) {
  return page.evaluate((ids) => {
    const canvas = document.querySelector('.react-flow')!.getBoundingClientRect()
    const surface = document.querySelector('.canvas-surface')!.getBoundingClientRect()
    const left = Math.max(canvas.left, surface.left),
      right = Math.min(canvas.right, surface.right)
    const top = Math.max(canvas.top, surface.top),
      bottom = Math.min(canvas.bottom, surface.bottom)
    const chrome = [...document.querySelectorAll('[data-workbench-canvas-obstruction]')]
      .map((element) => element.getBoundingClientRect())
      .filter(
        (rect) => rect.right > left && rect.left < right && rect.bottom > top && rect.top < bottom
      )
    const safe = {
      left: left + 24,
      right: right - 24,
      top:
        Math.max(
          top,
          ...chrome
            .filter((rect) => (rect.top + rect.bottom) / 2 <= (top + bottom) / 2)
            .map((rect) => rect.bottom)
        ) + 24,
      bottom:
        Math.min(
          bottom,
          ...chrome
            .filter((rect) => (rect.top + rect.bottom) / 2 > (top + bottom) / 2)
            .map((rect) => rect.top)
        ) - 24
    }
    const targets = ids.map((id) =>
      document.querySelector(`.react-flow__node[data-id="${id}"]`)!.getBoundingClientRect()
    )
    const bounds = {
      left: Math.min(...targets.map((rect) => rect.left)),
      right: Math.max(...targets.map((rect) => rect.right)),
      top: Math.min(...targets.map((rect) => rect.top)),
      bottom: Math.max(...targets.map((rect) => rect.bottom))
    }
    return {
      safe,
      bounds,
      centerError: Math.max(
        Math.abs((bounds.left + bounds.right - safe.left - safe.right) / 2),
        Math.abs((bounds.top + bounds.bottom - safe.top - safe.bottom) / 2)
      ),
      overflow: Math.max(
        safe.left - bounds.left,
        bounds.right - safe.right,
        safe.top - bounds.top,
        bounds.bottom - safe.bottom
      )
    }
  }, ids)
}

export async function waitForQuickExecutionTargetFocus(
  page: Page,
  ids: readonly string[]
): Promise<void> {
  await pollUntilState({
    description: 'quick execution target to be centered and fully visible in the safe canvas area',
    observe: () => readQuickExecutionFocusGeometry(page, ids),
    accept: ({ centerError, overflow }) => centerError < 2 && overflow < 1,
    timeoutMs: 5000
  })
}
