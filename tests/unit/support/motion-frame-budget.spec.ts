import {
  activeSamples,
  assessCadence,
  assessFrameCpu,
  frameVerdict,
  frameRegressions
} from '../../support/motionFrameBudget'
import { frameTrace } from '../../support/motionFrameTraceE2e'

describe('animation acceptance', () => {
  it('compares measurable frame changes without imposing an additional ideal grade', () => {
    const smooth = assessCadence(100, [Array(100).fill(10)])
    const slightlySlower = assessCadence(100, [Array(100).fill(10.3)])
    expect(frameRegressions(smooth, slightlySlower)).toEqual([])
    expect(frameVerdict([slightlySlower])).toEqual({ meetsMinimum: true })
  })

  it.each([60, 120, 144, 240])('rejects a stable half-rate animation at %i Hz', (hz) => {
    const period = 1000 / hz
    const good = assessCadence(hz, [Array(120).fill(period)])
    const slow = assessCadence(hz, [Array(120).fill(2 * period)])
    expect(good).toMatchObject({ meetsMinimum: true, missedCycles: 0 })
    expect(slow).toMatchObject({
      meetsMinimum: false,
      missedCycles: 120,
      missedRatio: 0.5,
      lateRatio: 1,
      longestRun: 120
    })
    expect(slow!.effectiveHz).toBeCloseTo(hz / 2)
    expect(frameRegressions(good, slow)).toContain('p95')
    expect(frameRegressions(good, slow)).toContain('missedRatio')
  })

  it('excludes stationary time, separates motion windows and clips by overlap for long tasks', () => {
    const result = activeSamples(
      [
        { start: 10, end: 40 },
        { start: 200, end: 240 }
      ],
      [0, 10, 20, 40, 60, 150, 200, 220, 230, 245],
      [
        { startTime: 0, duration: 50 },
        { startTime: 50, duration: 80 },
        { startTime: 230, duration: 60 }
      ]
    )
    expect(result).toEqual({
      intervals: [
        [10, 20],
        [20, 10]
      ],
      longTasks: [50, 60]
    })
    expect(assessCadence(100, result.intervals)!.longestRun).toBe(1)
  })

  it('keeps over-budget, missed refreshes, runs, pauses and main thread work separate', () => {
    const result = assessCadence(100, [[10, 11, 15, 20, 10, 25, 10, 40]], [55])
    expect(result).toMatchObject({
      p50: 11,
      p95: 40,
      p99: 40,
      maximum: 40,
      overBudget: 5,
      singleMisses: 2,
      multiMisses: 2,
      missedCycles: 7,
      lateRatio: 0.5,
      longestRun: 2,
      longestRunMs: 40,
      pauses: 1,
      longTasks: 1,
      meetsMinimum: false
    })
  })

  it('distinguishes scattered losses from a burst at the same frequency', () => {
    const regular = Array(98).fill(10)
    const dispersed = assessCadence(100, [[20, ...regular, 20]])
    expect(dispersed).toMatchObject({ meetsMinimum: true })
    const burst = assessCadence(100, [[...regular, 20, 20]])
    expect(burst).toMatchObject({ longestRun: 2, longestRunMs: 40, meetsMinimum: false })
    expect(frameRegressions(dispersed, burst)).toContain('burst')
    expect(assessCadence(100, [regular], [50])?.meetsMinimum).toBe(false)
  })

  it('counts distinct bursts without joining gestures or hiding a sub-50 ms pause at 240 Hz', () => {
    const t = 1000 / 240
    const result = assessCadence(240, [
      [2 * t, 2 * t, t, 2 * t],
      [2 * t, t, 2 * t, 2 * t, 2 * t, t, 4 * t]
    ])
    expect(result).toMatchObject({ bursts: 2, longestRun: 3, pauses: 1, longTasks: 0 })
    expect(result!.longestRunMs).toBeCloseTo(6 * t)
  })

  it('flags a change from 2% to 3% even though both pass the minimum', () => {
    const a = Array(100).fill(10)
    a[10] = 20
    a[30] = 20
    const before = assessCadence(100, [a])
    a[50] = 20
    const after = assessCadence(100, [a])
    expect(before?.meetsMinimum).toBe(true)
    expect(after?.meetsMinimum).toBe(true)
    expect(frameRegressions(before, after)).toContain('lateRatio')
  })

  it('does not pass an absent refresh rate, insufficient samples or incomparable measurements', () => {
    expect(assessCadence(0, [Array(60).fill(10)])).toBeNull()
    expect(assessCadence(120, [])).toBeNull()
    expect(assessCadence(120, [[8, 8]])?.meetsMinimum).toBeNull()
    expect(assessFrameCpu(120, [])).toBeNull()
    expect(frameRegressions(null, null)).toBeNull()
    const short = assessCadence(120, [[8, 8]])
    const full = assessCadence(120, [Array(40).fill(8)])
    expect(frameRegressions(short, full)).toBeNull()
    expect(frameRegressions(full, short)).toBeNull()
    expect(
      frameRegressions(
        assessCadence(60, [Array(40).fill(16)]),
        assessCadence(120, [Array(40).fill(8)])
      )
    ).toBeNull()
  })

  it('checks main-thread CPU against one refresh independently of callback cadence', () => {
    const costs = [...Array(94).fill(6), 8, 8, 8, 8, 8, 14]
    expect(assessFrameCpu(120, costs)).toMatchObject({
      p50: 6,
      p95: 8,
      p99: 8,
      maximum: 14,
      meetsMinimum: true
    })
    expect(assessFrameCpu(144, costs)?.meetsMinimum).toBe(false)
  })

  it('flags cadence deterioration even while both versions meet the minimum', () => {
    const base = assessCadence(120, [Array(100).fill(8.33)])
    const after = assessCadence(120, [[...Array(98).fill(8.33), 16.67, 8.33]])
    expect(frameRegressions(base, after)).toContain('lateRatio')
    expect(frameRegressions(base, base)).toEqual([])
  })

  it('checks cadence even below the missed-refresh threshold and keeps CPU comparisons separate', () => {
    const steady = assessCadence(120, [Array(100).fill(8.33)])
    const jitter = assessCadence(120, [Array(100).fill(10)])
    expect(jitter).toMatchObject({ missedCycles: 0, meetsMinimum: false })
    expect(frameRegressions(steady, jitter)).toEqual(
      expect.arrayContaining(['p95', 'p99', 'effectiveHz', 'minimum'])
    )
    expect(frameRegressions(steady, assessFrameCpu(120, Array(100).fill(8.33)))).toBeNull()
  })

  it('does not hide a local stall or missing evidence in a large passing sample', () => {
    const steady = assessCadence(100, [Array(1000).fill(10)])
    const failed = assessCadence(100, [[10, 20, 20]])
    expect(frameVerdict([steady])).toEqual({ meetsMinimum: true })
    expect(frameVerdict([steady, failed, null])).toEqual({
      meetsMinimum: false
    })
    expect(frameVerdict([steady, null])).toEqual({ meetsMinimum: null })
    expect(frameVerdict([])).toEqual({ meetsMinimum: null })
  })
})

describe('renderer timing evidence', () => {
  const marker = { name: 'cleancode-motion-clock', ph: 'I', pid: 2, tid: 3, ts: 100000 }
  const windows = [{ start: 10, end: 250 }]

  it('uses thread time, avoids nested paint duplication and matches unique presentation times', () => {
    const events = Array.from({ length: 22 }, (_, i) => {
      const ts = marker.ts + 10000 * i
      const frame = {
        ...marker,
        ts,
        ph: 'X',
        name: 'ProxyMain::BeginMainFrame',
        dur: 7000,
        tdur: 5000
      }
      const args = { id: String(i) }
      return [
        frame,
        { ...frame, tid: 4, tdur: 9999 },
        { ...frame, name: 'Layout', ts: ts + 500, dur: 2000, tdur: 1000 },
        { ...frame, name: 'Paint', ts: ts + 3000, dur: 1200, tdur: 900 },
        { ...frame, name: 'Paint', ts: ts + 3050, dur: 500, tdur: 300 },
        { ...marker, name: 'AnimationFrame', ph: 'b', ts, args },
        {
          ...marker,
          name: 'AnimationFrame::Presentation',
          ph: 'n',
          ts: ts + (i === 1 ? 20000 : 10000),
          args
        }
      ]
    }).flat()
    const trace = frameTrace([marker, ...events], 10)(100, windows)
    expect(trace).toMatchObject({
      submitted: 22,
      matched: 22,
      cpu: { count: 22, p95: 5, meetsMinimum: true },
      layoutMs: { p95: 1 },
      paintMs: { p95: 0.9 },
      chromiumPresentation: { count: 20, missedCycles: 1, meetsMinimum: false }
    })
  })

  it('does not infer CPU time from wall time or present a partial trace as complete', () => {
    const events = [
      marker,
      { ...marker, name: 'ProxyMain::BeginMainFrame', ph: 'X', dur: 9999 },
      { ...marker, name: 'AnimationFrame', ph: 'b', args: { id: 'not-presented' } }
    ]
    expect(frameTrace(events, 10)(100, windows)).toMatchObject({
      cpu: null,
      chromiumPresentation: null,
      submitted: 1,
      matched: 0
    })
    expect(frameTrace([], 10)(100, windows)).toBeNull()
  })
})
