export interface SpringFrameScheduler {
  readonly cancelFrame: (frameId: number) => void
  readonly now: () => number
  readonly requestFrame: (callback: FrameRequestCallback) => number
}

export const browserSpringFrameScheduler: SpringFrameScheduler = {
  cancelFrame: (id) => {
    if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(id)
    else window.clearTimeout(id)
  },
  now: () => window.performance.now(),
  requestFrame: (callback) =>
    typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame(callback)
      : window.setTimeout(() => callback(window.performance.now()), 1000 / 60)
}

export class SpringFrameClock {
  constructor(private timestamp: number) {}

  elapsedSecondsAt(timestamp: number): number {
    // The first RAF timestamp can predate the intent that requested the frame.
    if (timestamp <= this.timestamp) return 0
    const elapsed = (timestamp - this.timestamp) / 1000
    this.timestamp = timestamp
    return elapsed
  }
}

export function createSpringFrameLoop(
  advance: (elapsedSeconds: number, timestamp: number) => boolean,
  scheduler: SpringFrameScheduler = browserSpringFrameScheduler
) {
  let frameId: number | null = null
  let clock: SpringFrameClock | null = null

  function tick(timestamp: number): void {
    frameId = null
    if (clock === null) return
    if (
      advance(clock.elapsedSecondsAt(timestamp), timestamp) &&
      clock !== null &&
      frameId === null
    ) {
      frameId = scheduler.requestFrame(tick)
    }
  }

  function startSegment(): void {
    clock = new SpringFrameClock(scheduler.now())
    if (frameId === null) frameId = scheduler.requestFrame(tick)
  }

  return {
    get pending() {
      return frameId !== null
    },
    // Consume the part of an active frame before an input changes its target.
    takeElapsedSeconds(): number {
      return frameId !== null && clock ? clock.elapsedSecondsAt(scheduler.now()) : 0
    },
    startSegment,
    ensureRunning(): void {
      if (frameId === null) startSegment()
    },
    cancel(): void {
      if (frameId !== null) scheduler.cancelFrame(frameId)
      frameId = null
      clock = null
    }
  }
}
