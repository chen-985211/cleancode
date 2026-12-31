import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compareTimings, summarizeTimings, writeTimingReport } from '../../support/uxMeasurements'

const samples = (ms: number, count = 20) => Array<number>(count).fill(ms)
const series = (ms: number, count?: number) => summarizeTimings({ ready: samples(ms, count) })

describe('operation latency regressions', () => {
  it.each([
    [10, 12, true],
    [10.3, 12.36, true],
    [18.9, 24, true],
    [10, 11.99, false],
    [1500, 1500, false],
    [1500, 100, false]
  ] as const)('compares %d to %d ms without an absolute cutoff', (before, after, retest) => {
    expect(compareTimings(series(before), series(after))?.ready).toMatchObject({
      statistic: 'p95',
      before,
      after,
      retest
    })
  })

  it('uses the nearest-rank tail on warm returns and the median for small recovery samples', () => {
    const before = summarizeTimings({ warm: samples(10), recovery: [200, 10, 10] })
    const after = summarizeTimings({ warm: [...samples(10, 18), 12, 16], recovery: [500, 11, 11] })
    expect(after.recovery).toEqual({ count: 3, median: 11, maximum: 500, p95: null })
    expect(compareTimings(before, after)).toMatchObject({
      warm: { statistic: 'p95', after: 12, retest: true },
      recovery: { statistic: 'median', after: 11, retest: false }
    })
  })

  it('keeps incomparable samples out of a verdict and rejects incomplete current evidence', () => {
    expect(compareTimings(undefined, series(5))).toBeNull()
    expect(compareTimings(series(150, 10), series(180, 10))?.ready).toMatchObject({
      statistic: 'median',
      retest: true
    })
    expect(compareTimings(series(0), series(1))?.ready).toBeNull()
    expect(compareTimings(series(5, 19), series(5))?.ready).toBeNull()
    expect(compareTimings({}, series(5))?.ready).toBeNull()
    for (const ready of [[], [-1], [Infinity], [NaN]])
      expect(() => summarizeTimings({ ready })).toThrow()
  })

  it('reports drift against the stable version separately and never treats a missing or mismatched run as a pass', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cleancode-latency-'))
    const environment = { hz: 120, workload: [3, 3, 2, 2] }
    const file = 'rotation.json'
    try {
      vi.stubEnv('CLEANCODE_UX_BASELINE_DIR', join(root, 'previous'))
      vi.stubEnv('CLEANCODE_UX_STABLE_DIR', join(root, 'stable'))
      const record = (output: string, ms: number) =>
        writeTimingReport(file, environment, { ready: samples(ms) }, {}, join(root, output))
      await record('first', 9)
      const read = async (dir: string) => JSON.parse(await readFile(join(root, dir, file), 'utf8'))
      expect(await read('first')).toMatchObject({ comparisons: null, stableComparisons: null })
      await record('previous', 11)
      await record('stable', 10)
      await record('current', 12)
      expect(await read('current')).toMatchObject({
        comparisons: { ready: { retest: false } },
        stableComparisons: { ready: { retest: true } }
      })
      const previous = await read('previous')
      await writeFile(
        join(root, 'previous', file),
        JSON.stringify({ ...previous, environment: { ...environment, hz: 60 } })
      )
      await record('current', 12)
      expect((await read('current')).comparisons).toBeNull()
    } finally {
      vi.unstubAllEnvs()
      await rm(root, { recursive: true, force: true })
    }
  })
})
