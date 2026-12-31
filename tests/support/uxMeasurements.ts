import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { cpus, release } from 'node:os'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { ElectronApplication } from 'playwright'
import { distribution } from './motionFrameBudget'

export async function uxEnvironment(app: ElectronApplication) {
  const display = await app.evaluate(({ screen, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!
    const { displayFrequency, id, scaleFactor, bounds } = screen.getDisplayMatching(win.getBounds())
    const [x, y] = win.getPosition()
    return {
      platform: process.platform,
      arch: process.arch,
      electron: process.versions.electron,
      hz: displayFrequency,
      displayId: id,
      scaleFactor,
      size: win.getContentSize(),
      onScreen:
        x >= bounds.x &&
        x < bounds.x + bounds.width &&
        y >= bounds.y &&
        y < bounds.y + bounds.height
    }
  })
  return { os: release(), cpu: cpus()[0]?.model, ...display }
}

type Samples = Record<string, readonly number[]>
type Timings = ReturnType<typeof summarizeTimings>

export function summarizeTimings(samples: Samples) {
  return Object.fromEntries(
    Object.entries(samples).map(([name, values]) => {
      const stats = distribution(values)
      if (!stats) throw new Error('Missing or invalid duration samples for ' + name)
      return [
        name,
        {
          count: stats.count,
          median: stats.p50,
          maximum: stats.maximum,
          p95: stats.count >= 20 ? stats.p95 : null
        }
      ] as const
    })
  )
}

// One paired run can request a repeat. It cannot establish a confirmed regression.
export function compareTimings(previous: Timings | undefined, current: Timings) {
  if (!previous) return null
  return Object.fromEntries(
    Object.entries(current).map(([name, sample]) => {
      const statistic = sample.count >= 20 ? 'p95' : 'median'
      const before = previous[name]?.[statistic]
      const after = sample[statistic]
      if (
        previous[name]?.count !== sample.count ||
        typeof before !== 'number' ||
        !Number.isFinite(before) ||
        before <= 0 ||
        after === null
      )
        return [name, null] as const
      const ratio = after / before
      return [
        name,
        {
          statistic,
          before,
          after,
          changePercent: Number(((ratio - 1) * 100).toFixed(4)),
          // At the boundary 10.3 * 1.2 can be slightly larger than 12.36.
          retest: ratio >= 1.2 - Number.EPSILON
        }
      ] as const
    })
  )
}

/** Baseline directories mirror test-results. Never promote a local run implicitly. */
export async function writeUxReport<T extends { environment: object }, R>(
  file: string,
  report: T,
  compare: (previous: T) => R,
  { previousFile, output = 'test-results' }: { previousFile?: string; output?: string } = {}
) {
  const read = async (directory?: string, override?: string) => {
    const path = override || (directory && join(directory, file))
    if (!path) return null
    let content: string
    try {
      content = await readFile(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
    const previous = JSON.parse(content) as T
    return isDeepStrictEqual(previous?.environment, report.environment) ? compare(previous) : null
  }
  const comparisons = await read(process.env.CLEANCODE_UX_BASELINE_DIR, previousFile)
  const stableComparisons = await read(process.env.CLEANCODE_UX_STABLE_DIR)
  const path = join(output, file)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify({ ...report, comparisons, stableComparisons }, null, 2))
  return { comparisons, stableComparisons }
}

export async function writeTimingReport(
  file: string,
  environment: object,
  samples: Samples,
  evidence: object,
  output?: string
) {
  const timings = summarizeTimings(samples)
  const comparisons = await writeUxReport(
    file,
    { ...evidence, environment, timings },
    (previous) => compareTimings(previous.timings, timings),
    { output }
  )
  return { timings, ...comparisons }
}
