import type { Page } from 'playwright'
import { assessCadence, assessFrameCpu, distribution, type MotionWindow } from './motionFrameBudget'

// The trace clock and durations are in microseconds. tdur is thread CPU time,
// whereas dur also includes time the thread was descheduled.
type TraceEvent = {
  name: string
  ph: string
  pid: number
  tid: number
  ts: number
  dur?: number
  tdur?: number
  args?: { id?: string }
}

const clock = 'cleancode-motion-clock'
const keep = new Set([
  clock,
  'ProxyMain::BeginMainFrame',
  'Layout',
  'Paint',
  'UpdateLayoutTree',
  'AnimationFrame',
  'AnimationFrame::Presentation'
])

// Optional, separate from the uninstrumented timing run. Keep only timing events
// from this isolated renderer, never the complete trace or terminal contents.
export async function startFrameTrace(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  const events: TraceEvent[] = []
  cdp.on('Tracing.dataCollected', ({ value }) => {
    // CDP types the open-ended trace dictionaries as string maps.
    for (const event of value) {
      const { name, ph, pid, tid, ts, dur, tdur, args } = event as Partial<TraceEvent>
      if (
        name &&
        keep.has(name) &&
        ph &&
        typeof pid === 'number' &&
        typeof tid === 'number' &&
        typeof ts === 'number'
      ) {
        events.push({ name, ph, pid, tid, ts, dur, tdur, args: { id: args?.id } })
      }
    }
  })
  try {
    await cdp.send('Tracing.start', {
      categories: 'devtools.timeline,benchmark,blink.user_timing',
      transferMode: 'ReportEvents'
    })
    const reference = await page.evaluate((name) => performance.mark(name).startTime, clock)
    return async () => {
      try {
        const complete = new Promise<boolean>((resolve) =>
          cdp.once('Tracing.tracingComplete', (event) => resolve(!event.dataLossOccurred))
        )
        await cdp.send('Tracing.end')
        return frameTrace((await complete) ? events : [], reference)
      } finally {
        await cdp.detach()
      }
    }
  } catch (error) {
    await cdp.detach()
    throw error
  }
}

export function frameTrace(events: TraceEvent[], reference: number) {
  const marker = events.find((e) => e.name === clock)
  const main = events
    .filter((e) => marker && e.pid === marker.pid && e.tid === marker.tid)
    .sort((a, b) => a.ts - b.ts)
  const presented = new Map(
    main
      .filter((e) => e.name === 'AnimationFrame::Presentation' && e.args?.id)
      .map((e) => [e.args!.id!, e.ts])
  )
  return (hz: number, windows: MotionWindow[]) => {
    if (!marker || !windows.length) return null
    const frames: TraceEvent[] = []
    const parts = {
      UpdateLayoutTree: [] as number[],
      Layout: [] as number[],
      Paint: [] as number[]
    }
    let submitted = 0,
      matched = 0
    const intervals = windows.map(({ start, end }) => {
      const from = marker.ts + (start - reference) * 1000
      const to = marker.ts + (end - reference) * 1000
      const times = new Set<number>()
      for (const [index, e] of main.entries()) {
        if (e.ts < from) continue
        if (e.ts >= to) break
        if (e.name === 'AnimationFrame' && e.ph === 'b') {
          submitted++
          const timestamp = e.args?.id && presented.get(e.args.id)
          if (typeof timestamp === 'number') {
            matched++
            times.add(timestamp)
          }
        }
        if (e.name !== 'ProxyMain::BeginMainFrame' || e.ph !== 'X' || e.dur === undefined) continue
        frames.push(e)
        // Phase totals are diagnostic components, never added to the frame cost.
        const endTime = e.ts + e.dur
        for (const key of ['UpdateLayoutTree', 'Layout', 'Paint'] as const) {
          let until = 0,
            cost = 0
          for (let j = index + 1; j < main.length; j++) {
            const child = main[j]!
            if (child.ts >= endTime) break
            if (child.ph !== 'X' || child.name !== key || child.ts < until) continue
            if (child.tdur === undefined && child.dur) {
              cost = NaN
              break
            }
            cost += child.tdur ?? 0
            until = child.ts + (child.dur ?? 0)
          }
          if (Number.isFinite(cost)) parts[key].push(cost / 1000)
        }
      }
      // Multiple frames can share one presentation. Count that timestamp once.
      const sorted = [...times].sort((a, b) => a - b)
      return sorted.slice(1).map((ts, i) => (ts - sorted[i]!) / 1000)
    })
    const cpuMs = frames.flatMap((e) => (e.tdur === undefined ? [] : [e.tdur / 1000]))
    return {
      mainFrames: frames.length,
      cpuMs,
      cpu: cpuMs.length === frames.length ? assessFrameCpu(hz, cpuMs) : null,
      styleMs: distribution(parts.UpdateLayoutTree),
      layoutMs: distribution(parts.Layout),
      paintMs: distribution(parts.Paint),
      submitted,
      matched,
      intervals,
      chromiumPresentation: matched === submitted ? assessCadence(hz, intervals) : null
    }
  }
}
