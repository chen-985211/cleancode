import {
  TerminalWorkloadScheduler,
  type TerminalWorkloadSchedulerHost,
  type TerminalWorkloadTarget
} from '../../../../src/contexts/run/presentation/terminal-surface/terminalWorkloadScheduler'

describe('terminal output scheduler', () => {
  it('drains focused output before visible and hidden surfaces', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const hidden = createTarget('hidden', 'hidden', undefined, host.drainOrder)
    const visible = createTarget('visible', 'visible', undefined, host.drainOrder)
    const focused = createTarget('focused', 'focused', undefined, host.drainOrder)

    scheduler.register(hidden.target)
    scheduler.register(visible.target)
    scheduler.register(focused.target)
    hidden.enqueue()
    visible.enqueue()
    focused.enqueue()

    await host.flushIdle({ didTimeout: true, timeRemaining: () => 0 })
    expect(host.drainOrder).toEqual([])
    await host.flushFrame(8)
    await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })
    await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })

    expect(host.drainOrder).toEqual(['focused', 'visible', 'hidden'])
  })

  it('round-robins surfaces within the same visibility priority', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const first = createTarget('first', 'visible', undefined, host.drainOrder)
    const second = createTarget('second', 'visible', undefined, host.drainOrder)
    scheduler.register(first.target)
    scheduler.register(second.target)
    first.enqueue(2)
    second.enqueue(2)

    for (let turn = 0; turn < 4; turn += 1) {
      await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })
    }

    expect(host.drainOrder).toEqual(['first', 'second', 'first', 'second'])
  })

  it('promotes a newly focused surface from the idle lane to the next frame', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const target = createTarget('terminal', 'visible', undefined, host.drainOrder)
    scheduler.register(target.target)
    target.enqueue()

    expect(host.pendingIdleCallbacks()).toBe(1)
    target.setPriority('focused')

    expect(host.pendingIdleCallbacks()).toBe(0)
    expect(host.pendingFrames()).toBe(1)
    await host.flushFrame(8)
    expect(host.drainOrder).toEqual(['terminal'])
  })

  it('defers non-focused output during direct interaction but gives it a starvation turn', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const visible = createTarget('visible', 'visible', undefined, host.drainOrder)
    scheduler.register(visible.target)

    scheduler.beginInteraction('canvas')
    visible.enqueue()

    expect(host.pendingFrames()).toBe(0)
    expect(host.pendingIdleCallbacks()).toBe(1)

    await host.flushIdle({ didTimeout: false, timeRemaining: () => 0 })
    expect(host.drainOrder).toEqual([])

    host.advanceNow(250)
    await host.flushIdle({ didTimeout: true, timeRemaining: () => 0 })
    expect(host.drainOrder).toEqual(['visible'])

    visible.enqueue()
    scheduler.endInteraction('canvas')
    await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })

    expect(host.drainOrder).toEqual(['visible', 'visible'])
  })

  it('derives later batch sizes from observed drain time and the current host budget', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const focused = createTarget(
      'focused',
      'focused',
      { bytesWritten: 1_000, durationMs: 2 },
      host.drainOrder
    )
    scheduler.register(focused.target)

    focused.enqueue(2)
    await host.flushFrame(8)
    await host.flushFrame(16)

    expect(focused.requestedBatchBytes[0]).toBeNull()
    expect(focused.requestedBatchBytes[1]).toBe(2_000)
  })

  it('uses spare sidebar frames for visible logs while hidden output and initialization wait', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const visible = createTarget(
      'visible',
      'visible',
      { bytesWritten: 1000, durationMs: 1 },
      host.drainOrder
    )
    const hidden = createTarget('hidden', 'hidden', undefined, host.drainOrder)
    scheduler.register(hidden.target)
    scheduler.register(visible.target)
    scheduler.beginInteraction('sidebar')
    hidden.enqueue()
    hidden.enqueueInitialization()
    visible.enqueue(3)

    await host.flushIdle({ didTimeout: false, timeRemaining: () => 0 })
    expect(host.drainOrder).toEqual([])
    for (const idleMs of [8, 2]) {
      await host.flushIdle({ didTimeout: false, timeRemaining: () => idleMs })
    }
    expect(host.drainOrder).toEqual(['visible'])
    for (const idleMs of [4, 48]) {
      await host.flushIdle({ didTimeout: false, timeRemaining: () => idleMs })
    }
    expect(host.drainOrder).toEqual(['visible', 'visible', 'visible'])
    expect(visible.requestedBatchBytes.slice(1)).toEqual([1000, 2000])

    host.advanceNow(250)
    await host.flushIdle({ didTimeout: true, timeRemaining: () => 0 })
    expect(host.drainOrder.at(-1)).toBe('hidden')
    scheduler.endInteraction('sidebar')
    await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })
    expect(host.drainOrder.at(-1)).toBe('initialize:hidden')
    scheduler.dispose()
  })

  it.each([
    { measured: false, release: 'deadline' },
    { measured: true, release: 'deadline' },
    { measured: true, release: 'end' }
  ])(
    'defers an oversized sidebar fragment while other terminals progress (measured: $measured, release: $release)',
    async ({ measured, release }) => {
      const host = createHost()
      const scheduler = new TerminalWorkloadScheduler({ host })
      const fragment = { bytesWritten: 1024, durationMs: 1 }
      const large = createTarget('large', 'visible', fragment, host.drainOrder)
      const small = createTarget('small', 'visible', undefined, host.drainOrder)
      const focused = createTarget('focused', 'focused', undefined, host.drainOrder)
      for (const { target } of [large, small, focused]) scheduler.register(target)
      const idle = () => host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })
      if (measured) {
        large.enqueue()
        await idle()
        expect(host.drainOrder.pop()).toBe('large')
      }
      scheduler.beginInteraction('sidebar')
      fragment.bytesWritten = 256 * 1024
      large.enqueue()
      await idle()
      expect(host.drainOrder).toEqual([])
      small.enqueue()
      await idle()
      expect(host.drainOrder).toEqual(['small'])
      focused.enqueue()
      await host.flushFrame(16)
      expect(host.drainOrder).toEqual(['small', 'focused'])
      host.advanceNow(233)
      await idle()
      expect(large.target.hasPendingOutput()).toBe(true)
      if (release === 'end') scheduler.endInteraction('sidebar')
      else host.advanceNow(1)
      await idle()
      expect(host.drainOrder).toEqual(['small', 'focused', 'large'])
      expect(large.target.hasPendingOutput()).toBe(false)
      scheduler.dispose()
    }
  )

  it.each(['canvas', 'object-motion', 'input'])(
    'protects %s when it overlaps sidebar motion',
    async (interaction) => {
      const host = createHost()
      const scheduler = new TerminalWorkloadScheduler({ host })
      const visible = createTarget('visible', 'visible', undefined, host.drainOrder)
      scheduler.register(visible.target)
      scheduler.beginInteraction('sidebar')
      visible.enqueue()
      if (interaction === 'input') visible.emitInput()
      else scheduler.beginInteraction(interaction)
      await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })
      expect(host.drainOrder).toEqual([])
      if (interaction === 'input') await host.flushFrame(8)
      else scheduler.endInteraction(interaction)
      await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })
      expect(host.drainOrder).toEqual(['visible'])
      scheduler.dispose()
    }
  )

  it('treats terminal input as interaction until the next painted frame', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const focused = createTarget('focused', 'focused', undefined, host.drainOrder)
    const visible = createTarget('visible', 'visible', undefined, host.drainOrder)
    scheduler.register(focused.target)
    scheduler.register(visible.target)

    visible.enqueue()
    focused.emitInput()

    expect(host.pendingFrames()).toBe(1)
    expect(host.pendingIdleCallbacks()).toBe(1)
    await host.flushFrame(8)
    await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })

    expect(host.drainOrder).toEqual(['visible'])
  })

  it('runs non-critical renderer initialization only after interaction yields', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const hidden = createTarget('hidden', 'hidden', undefined, host.drainOrder)
    scheduler.register(hidden.target)

    scheduler.beginInteraction('sidebar')
    hidden.enqueueInitialization()
    await host.flushIdle({ didTimeout: true, timeRemaining: () => 0 })

    expect(host.drainOrder).toEqual([])

    scheduler.endInteraction('sidebar')
    await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })

    expect(host.drainOrder).toEqual(['initialize:hidden'])
  })

  it('advances only the bounded output blocking a returning viewport, even during a sidebar slide', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const visible = createTarget('returning', 'hidden', undefined, host.drainOrder)
    const ordinary = createTarget('ordinary', 'visible', undefined, host.drainOrder)
    const focused = createTarget('focused', 'focused', undefined, host.drainOrder)
    let waiting = true
    scheduler.register(ordinary.target)
    scheduler.register(focused.target)
    scheduler.register({ ...visible.target, blocksFirstPaint: () => waiting })
    scheduler.beginInteraction('sidebar')
    ordinary.enqueue()
    visible.enqueue(2)
    expect(host.idleTimeouts()).toEqual([250])
    visible.setPriority('visible')
    expect(host.idleTimeouts()).toEqual([8])
    const timeout = { didTimeout: true, timeRemaining: () => 0 }
    scheduler.beginInteraction('canvas')
    await host.flushIdle(timeout)
    scheduler.endInteraction('canvas')
    visible.emitInput()
    await host.flushIdle(timeout)
    expect(host.drainOrder).toEqual([])
    focused.enqueue()
    await host.flushIdle(timeout)
    await host.flushFrame(9)
    expect(host.drainOrder).toEqual(['focused'])
    await host.flushIdle(timeout)
    expect(host.drainOrder).toEqual(['focused', 'returning'])
    expect(visible.requestedBatchBytes).toEqual([2048])
    waiting = false
    await host.flushIdle(timeout)
    expect(host.drainOrder).toEqual(['focused', 'returning'])
    scheduler.dispose()
  })

  it('keeps oversized output outside the early first-paint turn', () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const big = createTarget('big', 'visible', { bytesWritten: 2049, durationMs: 2 })
    scheduler.register({ ...big.target, blocksFirstPaint: () => true })
    big.enqueue()
    expect(host.idleTimeouts()).toEqual([250])
    scheduler.dispose()
  })

  it('gives a foreground first frame an early turn without stealing time from direct input', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const returning = createTarget('returning', 'hidden', undefined, host.drainOrder)
    scheduler.register(returning.target)
    returning.enqueueInitialization()
    expect(host.idleTimeouts()).toEqual([250])
    returning.setPriority('visible')
    expect(host.idleTimeouts()).toEqual([8])
    host.advanceNow(3)
    returning.setPriority('focused')
    expect(host.idleTimeouts()).toEqual([5])
    scheduler.beginInteraction('canvas')
    expect(host.idleTimeouts()).toEqual([])
    scheduler.endInteraction('canvas')
    returning.emitInput()
    expect(host.idleTimeouts()).toEqual([])
    await host.flushFrame(8)
    const background = createTarget('background', 'hidden', undefined, host.drainOrder)
    scheduler.register(background.target)
    background.enqueue(1)
    await host.flushIdle({ didTimeout: true, timeRemaining: () => 0 })
    expect(host.drainOrder).toEqual(['initialize:returning'])
    await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })
    expect(host.drainOrder.at(-1)).toBe('background')
    scheduler.dispose()
  })

  it('stages bulk renderer initialization one visible-first task per idle slice', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const hidden = createTarget('hidden', 'hidden', undefined, host.drainOrder)
    const visible = createTarget('visible', 'visible', undefined, host.drainOrder)
    scheduler.register(hidden.target)
    scheduler.register(visible.target)

    hidden.enqueueInitialization()
    visible.enqueueInitialization()
    await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })

    expect(host.drainOrder).toEqual(['initialize:visible'])

    await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })

    expect(host.drainOrder).toEqual(['initialize:visible', 'initialize:hidden'])
  })

  it.each(['focused', 'visible', 'hidden'] as const)(
    'initializes a returning viewport while %s output remains continuously backlogged',
    async (priority) => {
      const host = createHost()
      const scheduler = new TerminalWorkloadScheduler({ host })
      const streaming = createTarget('streaming', priority, undefined, host.drainOrder)
      const returning = createTarget('returning', 'visible', undefined, host.drainOrder)
      scheduler.register(streaming.target)
      scheduler.register(returning.target)
      streaming.enqueue(100)
      returning.enqueueInitialization()

      for (let turn = 0; turn < 20; turn += 1) {
        streaming.enqueue()
        await host.flushFrame(16)
        await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })
      }

      expect(streaming.target.hasPendingOutput()).toBe(true)
      expect(host.drainOrder).toContain('streaming')
      expect(host.drainOrder.filter((id) => id === 'initialize:returning')).toHaveLength(1)
      scheduler.dispose()
    }
  )

  it.each([
    ['focused', false],
    ['visible', false],
    ['focused', true],
    ['visible', true]
  ] as const)(
    'services every hidden response owner under continuous %s output, interacting=%s',
    async (priority, interacting) => {
      const host = createHost()
      const scheduler = new TerminalWorkloadScheduler({ host })
      const streaming = createTarget('streaming', priority, undefined, host.drainOrder)
      scheduler.register(streaming.target)
      streaming.enqueue(100)
      const hidden = Array.from({ length: 6 }, (_, index) =>
        createTarget(`hidden-${index}`, 'hidden', undefined, host.drainOrder)
      )
      for (const target of hidden) {
        scheduler.register(target.target)
        target.enqueue(2)
      }
      if (interacting) scheduler.beginInteraction('canvas')

      for (let turn = 0; turn < 50; turn += 1) {
        streaming.enqueue()
        await host.flushFrame(16)
        await host.flushIdle({ didTimeout: interacting, timeRemaining: () => 8 })
      }

      expect(streaming.target.hasPendingOutput()).toBe(true)
      for (const target of hidden) {
        expect(host.drainOrder.filter((id) => id === target.target.id)).toHaveLength(2)
      }
      scheduler.dispose()
    }
  )

  it('keeps the deadline for deferred work when incoming output reschedules the idle callback', () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const streaming = createTarget('streaming', 'focused')
    const hidden = createTarget('hidden', 'hidden')
    scheduler.register(streaming.target)
    scheduler.register(hidden.target)
    scheduler.beginInteraction('canvas')
    hidden.enqueue()
    const initialTimeout = host.idleTimeouts()[0]!
    expect(initialTimeout).toBeGreaterThan(0)
    host.advanceNow(initialTimeout - 1)

    streaming.enqueue()

    expect(host.idleTimeouts()).toEqual([1])
    scheduler.dispose()
  })

  it('services an expired hidden stream even when output notifications arrive every millisecond', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const streaming = createTarget('streaming', 'focused', undefined, host.drainOrder)
    const hidden = createTarget('hidden', 'hidden', undefined, host.drainOrder)
    scheduler.register(streaming.target)
    scheduler.register(hidden.target)
    hidden.enqueue()
    for (let turn = 0; turn < 300; turn += 1) {
      host.advanceNow(1)
      streaming.enqueue()
      if (host.idleTimeouts().some((timeout) => timeout === 0)) {
        await host.flushIdle({ didTimeout: true, timeRemaining: () => 0 })
      }
    }
    expect(streaming.target.hasPendingOutput()).toBe(true)
    expect(host.drainOrder).toContain('hidden')
    scheduler.dispose()
  })

  it('keeps overdue initialization out of a gesture, then runs it without waiting for output to stop', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const streaming = createTarget('streaming', 'focused', undefined, host.drainOrder)
    const returning = createTarget('returning', 'visible', undefined, host.drainOrder)
    scheduler.register(streaming.target)
    scheduler.register(returning.target)
    streaming.enqueue(100)
    scheduler.beginInteraction('canvas')
    returning.enqueueInitialization()

    for (let turn = 0; turn < 20; turn += 1) {
      await host.flushFrame(16)
      await host.flushIdle({ didTimeout: true, timeRemaining: () => 0 })
    }
    expect(host.drainOrder).not.toContain('initialize:returning')

    scheduler.endInteraction('canvas')
    await host.flushIdle({ didTimeout: true, timeRemaining: () => 0 })

    expect(host.drainOrder.filter((id) => id === 'initialize:returning')).toHaveLength(1)
    expect(streaming.target.hasPendingOutput()).toBe(true)
    scheduler.dispose()
  })

  it('shares overdue turns between first-frame initialization and hidden output', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const streaming = createTarget('streaming', 'focused', undefined, host.drainOrder)
    const returning = createTarget('returning', 'visible', undefined, host.drainOrder)
    const hidden = createTarget('hidden', 'hidden', undefined, host.drainOrder)
    scheduler.register(streaming.target)
    scheduler.register(returning.target)
    scheduler.register(hidden.target)
    streaming.enqueue(100)
    hidden.enqueue(100)
    returning.enqueueInitialization()

    for (let turn = 0; turn < 40; turn += 1) {
      await host.flushFrame(16)
      await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })
    }

    expect(streaming.target.hasPendingOutput()).toBe(true)
    expect(hidden.target.hasPendingOutput()).toBe(true)
    expect(host.drainOrder).toContain('hidden')
    expect(host.drainOrder.filter((id) => id === 'initialize:returning')).toHaveLength(1)
    scheduler.dispose()
  })

  it('reports bounded scheduling diagnostics without terminal output content', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const hidden = createTarget(
      'hidden',
      'hidden',
      { bytesWritten: 512, durationMs: 3 },
      host.drainOrder
    )
    scheduler.register(hidden.target)
    hidden.enqueue()
    host.advanceNow(12)

    expect(scheduler.getDiagnostics()).toEqual({
      lastDeferReason: 'background-idle',
      lastDrainDurationMs: 0,
      lastInputToOutputLatencyMs: 0,
      oldestPendingOutputAgeMs: 12,
      pendingOutputTargetCount: 1
    })

    await host.flushIdle({ didTimeout: false, timeRemaining: () => 8 })

    expect(scheduler.getDiagnostics()).toEqual({
      lastDeferReason: null,
      lastDrainDurationMs: 3,
      lastInputToOutputLatencyMs: 0,
      oldestPendingOutputAgeMs: 0,
      pendingOutputTargetCount: 0
    })
  })

  it('measures input-to-output latency by target without inspecting output content', async () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const focused = createTarget('focused', 'focused', undefined, host.drainOrder)
    scheduler.register(focused.target)

    focused.emitInput()
    host.advanceNow(5)
    focused.enqueue()
    await host.flushFrame(8)

    expect(scheduler.getDiagnostics().lastInputToOutputLatencyMs).toBe(13)
  })

  it('cancels scheduled work and ignores later target notifications after disposal', () => {
    const host = createHost()
    const scheduler = new TerminalWorkloadScheduler({ host })
    const focused = createTarget('focused', 'focused', undefined, host.drainOrder)
    const visible = createTarget('visible', 'visible', undefined, host.drainOrder)
    scheduler.register(focused.target)
    scheduler.register(visible.target)
    focused.enqueue()
    visible.enqueue()

    scheduler.dispose()
    focused.enqueue()
    visible.emitInput()

    expect(host.pendingFrames()).toBe(0)
    expect(host.pendingIdleCallbacks()).toBe(0)
  })
})

function createTarget(
  id: string,
  initialPriority: 'focused' | 'hidden' | 'visible',
  result = { bytesWritten: 128, durationMs: 1 },
  drainOrder: string[] = []
) {
  let pendingCount = 0
  let priority = initialPriority
  const pendingListeners = new Set<() => void>()
  const priorityListeners = new Set<() => void>()
  const inputListeners = new Set<() => void>()
  const nonCriticalWorkListeners = new Set<() => void>()
  const requestedBatchBytes: Array<number | null> = []
  let hasPendingInitialization = false
  const notifyPending = () => pendingListeners.forEach((listener) => listener())

  const target: TerminalWorkloadTarget = {
    drainOutput: async (maximumBatchBytes) => {
      requestedBatchBytes.push(maximumBatchBytes)
      if (pendingCount === 0) return null
      pendingCount -= 1
      drainOrder.push(id)
      notifyPending()
      return result
    },
    getOutputPriority: () => priority,
    hasPendingInitialization: () => hasPendingInitialization,
    hasPendingOutput: (maximumBatchBytes = Infinity) =>
      pendingCount > 0 && result.bytesWritten <= maximumBatchBytes,
    id,
    onOutputPendingChange: (listener) => {
      pendingListeners.add(listener)
      return () => pendingListeners.delete(listener)
    },
    onOutputPriorityChange: (listener) => {
      priorityListeners.add(listener)
      return () => priorityListeners.delete(listener)
    },
    onNonCriticalWorkChange: (listener) => {
      nonCriticalWorkListeners.add(listener)
      return () => nonCriticalWorkListeners.delete(listener)
    },
    onTerminalInput: (listener) => {
      inputListeners.add(listener)
      return () => inputListeners.delete(listener)
    },
    runInitialization: async () => {
      if (!hasPendingInitialization) return false
      hasPendingInitialization = false
      drainOrder.push(`initialize:${id}`)
      nonCriticalWorkListeners.forEach((listener) => listener())
      return true
    }
  }

  return {
    emitInput: () => inputListeners.forEach((listener) => listener()),
    enqueue: (count = 1) => {
      pendingCount += count
      notifyPending()
    },
    enqueueInitialization: () => {
      hasPendingInitialization = true
      nonCriticalWorkListeners.forEach((listener) => listener())
    },
    requestedBatchBytes,
    setPriority: (nextPriority: typeof priority) => {
      priority = nextPriority
      priorityListeners.forEach((listener) => listener())
    },
    target
  }
}

function createHost(): TerminalWorkloadSchedulerHost & {
  readonly advanceNow: (milliseconds: number) => void
  readonly drainOrder: string[]
  readonly flushFrame: (milliseconds: number) => Promise<void>
  readonly flushIdle: (deadline: IdleDeadline) => Promise<void>
  readonly pendingFrames: () => number
  readonly pendingIdleCallbacks: () => number
  readonly idleTimeouts: () => number[]
} {
  let now = 0
  let nextHandle = 1
  const frameCallbacks = new Map<number, FrameRequestCallback>()
  const idleCallbacks = new Map<number, IdleRequestCallback>()
  const idleTimeouts = new Map<number, number>()
  const drainOrder: string[] = []

  return {
    advanceNow: (milliseconds) => {
      now += milliseconds
    },
    cancelFrame: (handle) => frameCallbacks.delete(handle),
    cancelIdle: (handle) => {
      idleCallbacks.delete(handle)
      idleTimeouts.delete(handle)
    },
    drainOrder,
    flushFrame: async (milliseconds) => {
      now += milliseconds
      const callbacks = [...frameCallbacks.values()]
      frameCallbacks.clear()
      callbacks.forEach((callback) => callback(now))
      await Promise.resolve()
      await Promise.resolve()
    },
    flushIdle: async (deadline) => {
      const callbacks = [...idleCallbacks.values()]
      idleCallbacks.clear()
      idleTimeouts.clear()
      callbacks.forEach((callback) => callback(deadline))
      await Promise.resolve()
      await Promise.resolve()
    },
    now: () => now,
    pendingFrames: () => frameCallbacks.size,
    pendingIdleCallbacks: () => idleCallbacks.size,
    idleTimeouts: () => [...idleTimeouts.values()].map((deadline) => Math.max(0, deadline - now)),
    requestFrame: (callback) => {
      const handle = nextHandle++
      frameCallbacks.set(handle, callback)
      return handle
    },
    requestIdle: (callback, timeout) => {
      const handle = nextHandle++
      idleCallbacks.set(handle, callback)
      idleTimeouts.set(handle, now + timeout)
      return handle
    }
  }
}
