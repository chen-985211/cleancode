// All durations are in milliseconds. No frame-rate inference from the animation under test.
export type MotionWindow = { start: number; end: number }

export function activeSamples(
  windows: readonly MotionWindow[],
  timestamps: readonly number[],
  tasks: readonly { startTime: number; duration: number }[]
) {
  return {
    intervals: windows.map(({ start, end }) => {
      const ticks = timestamps.filter((t) => t >= start && t <= end)
      return ticks.slice(1).map((time, i) => time - ticks[i]!)
    }),
    longTasks: tasks
      .filter(
        (task) =>
          task.duration >= 50 &&
          windows.some(
            ({ start, end }) => task.startTime < end && task.startTime + task.duration > start
          )
      )
      .map((task) => task.duration)
  }
}

export function distribution(samples: readonly number[]) {
  if (!samples.length || samples.some((n) => !Number.isFinite(n) || n < 0)) return null
  const sorted = [...samples].sort((a, b) => a - b)
  const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1]!
  return {
    count: sorted.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    maximum: sorted.at(-1)!
  }
}

function budget(hz: number, values: readonly number[]) {
  const times = distribution(values)
  if (!times || !Number.isFinite(hz) || hz <= 0) return null
  const period = 1000 / hz
  return { ...times, hz, period, overBudget: values.filter((value) => value > period).length }
}

export function assessFrameCpu(hz: number, costs: readonly number[]) {
  const b = budget(hz, costs)
  if (!b) return null
  return {
    ...b,
    meetsMinimum: b.count < 20 ? null : b.p95 <= b.period && b.p99 <= 1.25 * b.period
  }
}

export function assessCadence(
  hz: number,
  windows: readonly number[][],
  longTasks: readonly number[] = []
) {
  const values = windows.flat()
  const b = budget(hz, values)
  if (!b || values.some((n) => n === 0)) return null
  let singleMisses = 0,
    multiMisses = 0,
    missedCycles = 0,
    pauses = 0,
    bursts = 0,
    longestRun = 0,
    longestRunMs = 0
  for (const intervals of windows) {
    let run = 0,
      duration = 0
    for (const dt of intervals) {
      if (dt >= Math.min(4 * b.period, 50)) pauses++
      const missed = Math.max(0, Math.round(dt / b.period) - 1)
      if (!missed) {
        run = 0
        duration = 0
        continue
      }
      if (missed === 1) singleMisses++
      else multiMisses++
      missedCycles += missed
      duration += dt
      run++
      if (run === 2) bursts++
      longestRun = Math.max(longestRun, run)
      longestRunMs = Math.max(longestRunMs, duration)
    }
  }
  const effectiveHz = (1000 * b.count) / values.reduce((sum, n) => sum + n, 0)
  const lateRatio = (singleMisses + multiMisses) / b.count
  const missedRatio = missedCycles / (b.count + missedCycles)
  const blocked = multiMisses > 0 || bursts > 0 || pauses > 0 || longTasks.length > 0
  const meetsMinimum =
    effectiveHz >= 0.95 * hz &&
    b.p95 <= 1.25 * b.period &&
    b.p99 <= 2.2 * b.period &&
    Math.max(lateRatio, missedRatio) <= 0.03
  return {
    ...b,
    effectiveHz,
    lateRatio,
    missedRatio,
    singleMisses,
    multiMisses,
    missedCycles,
    bursts,
    longestRun,
    longestRunMs,
    pauses,
    longTasks: longTasks.length,
    meetsMinimum: blocked ? false : b.count < 20 ? null : meetsMinimum
  }
}

type FrameResult = ReturnType<typeof assessCadence | typeof assessFrameCpu>

export function frameVerdict(results: readonly (FrameResult | undefined)[]) {
  if (results.some((r) => r?.meetsMinimum === false)) return { meetsMinimum: false }
  if (!results.length || results.some((r) => r?.meetsMinimum !== true))
    return { meetsMinimum: null }
  return { meetsMinimum: true }
}

// One pair produces review signals. Confirmation needs independent paired rounds.
export function frameRegressions(before: FrameResult, after: FrameResult) {
  if (!before || !after || before.count < 20 || after.count < 20 || before.hz !== after.hz)
    return null
  const beforeIsCadence = 'lateRatio' in before
  const afterIsCadence = 'lateRatio' in after
  if (beforeIsCadence !== afterIsCadence) return null
  const signals: string[] = []
  for (const p of ['p95', 'p99'] as const) {
    const delta = after[p] - before[p]
    if (delta >= 0.1 * before.period || (before[p] > 0 && delta >= 0.1 * before[p])) signals.push(p)
  }
  if (before.meetsMinimum && !after.meetsMinimum) signals.push('minimum')
  if (beforeIsCadence && afterIsCadence) {
    if (before.effectiveHz - after.effectiveHz >= 0.03 * before.hz) signals.push('effectiveHz')
    // Ratios are in [0, 1]. Avoid losing the boundary at e.g. 0.03 - 0.02.
    for (const key of ['lateRatio', 'missedRatio'] as const)
      if (after[key] - before[key] >= 0.01 - Number.EPSILON) signals.push(key)
    if (
      after.bursts > before.bursts ||
      (after.longestRun > 1 && after.longestRun > before.longestRun) ||
      after.multiMisses > before.multiMisses
    )
      signals.push('burst')
    if (after.pauses > before.pauses) signals.push('pause')
    if (after.longTasks > before.longTasks) signals.push('longTask')
  }
  return signals
}
