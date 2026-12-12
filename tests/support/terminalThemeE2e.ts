import type { Locator, Page } from 'playwright'
import { expect } from 'vitest'

import { pollUntilState } from './e2ePolling'

export async function expectTerminalPresentation(
  page: Page,
  viewport: Locator,
  visualTheme: 'dark' | 'light',
  projected: boolean
): Promise<void> {
  const projection = viewport.locator('..')

  await pollUntilState({
    description: 'terminal frame to present the expected theme',
    observe: () => projection.getAttribute('data-terminal-projected'),
    accept: (value) => value === String(projected),
    timeoutMs: 5000
  })
  expect(await viewport.evaluate((element) => getComputedStyle(element).filter)).toBe('none')

  const luminance = await pollUntilState({
    description: `${visualTheme} terminal center luminance`,
    observe: () => readCenterLuminance(page, viewport),
    accept: (value) => (visualTheme === 'dark' ? value < 0.2 : value > 0.8),
    intervalMs: 100,
    timeoutMs: 5_000
  })

  if (visualTheme === 'dark') {
    expect(luminance).toBeLessThan(0.2)
  } else {
    expect(luminance).toBeGreaterThan(0.8)
  }
}

async function readCenterLuminance(page: Page, viewport: Locator): Promise<number> {
  const screenshot = await viewport.screenshot()

  return page.evaluate(async (base64Png) => {
    const image = new Image()
    image.src = `data:image/png;base64,${base64Png}`
    await image.decode()

    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')

    if (!context) {
      throw new Error('Unable to create screenshot sampling context.')
    }

    context.drawImage(image, 0, 0)
    const sampleSize = 5
    const pixels = context.getImageData(
      Math.floor((canvas.width - sampleSize) / 2),
      Math.floor((canvas.height - sampleSize) / 2),
      sampleSize,
      sampleSize
    ).data
    let luminance = 0

    for (let index = 0; index < pixels.length; index += 4) {
      luminance +=
        (0.2126 * pixels[index]! + 0.7152 * pixels[index + 1]! + 0.0722 * pixels[index + 2]!) / 255
    }

    return luminance / (pixels.length / 4)
  }, screenshot.toString('base64'))
}
