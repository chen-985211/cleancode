import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from 'playwright'

// Compose untouched renderer screenshots at their native resolution. Row one
// compares light appearances, row two compares dark appearances.
export async function saveNativeThemeComparison(
  page: Page,
  directory: string,
  renderer: string,
  state: 'startup' | 'conversation' | 'program'
) {
  const program = state === 'program' ? 'program' : 'codex'
  const stage = state === 'startup' ? 'startup-' : ''
  const frames = [
    ['light', stage + '0', 'Direct light startup'],
    ['dark', stage + '1', 'Dark to light'],
    ['dark', stage + '0', 'Direct dark startup'],
    ['light', stage + '1', 'Light to dark']
  ]
  const images = await Promise.all(
    frames.map(async ([source, index, label]) => ({
      label,
      data: (
        await readFile(join(directory, `${program}-${renderer}-${source}-${index}.png`))
      ).toString('base64')
    }))
  )
  const data = await page.evaluate(async (entries) => {
    const shots = await Promise.all(
      entries.map(async ({ data }) => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + data
        await image.decode()
        return image
      })
    )
    const width = Math.max(...shots.map((s) => s.width))
    const height = Math.max(...shots.map((s) => s.height))
    const margin = 12
    const gap = 12
    const heading = 42
    const canvas = document.createElement('canvas')
    canvas.width = margin * 2 + width * 2 + gap
    canvas.height = margin * 2 + (height + heading) * 2 + gap
    const context = canvas.getContext('2d')!
    context.fillStyle = '#e4e7eb'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#182333'
    context.font = 'bold 21px sans-serif'
    for (const [i, image] of shots.entries()) {
      const x = margin + (i % 2) * (width + gap)
      const y = margin + Math.floor(i / 2) * (height + heading + gap)
      context.fillText(entries[i]!.label, x, y + 28)
      context.drawImage(image, x, y + heading)
    }
    return canvas.toDataURL('image/png').split(',')[1]!
  }, images)
  await writeFile(
    join(directory, `${program}-${renderer}-${state}-comparison.png`),
    Buffer.from(data, 'base64')
  )
}
