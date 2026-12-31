import {
  TerminalSurfaceRegistry,
  type TerminalSurface
} from '../../../../src/contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'

const normal = { level: 'normal', memoryGiB: 16 } as const
const warning = { ...normal, level: 'warning' } as const
const critical = { ...normal, level: 'critical' } as const

function setup() {
  let age = 0
  let next = 0
  const registry = new TerminalSurfaceRegistry(undefined, () => 'lease-' + ++next, undefined, {
    register: () => () => undefined,
    getDiagnostics: () => ({
      lastDeferReason: null,
      lastDrainDurationMs: 0,
      lastInputToOutputLatencyMs: 0,
      oldestPendingOutputAgeMs: age,
      pendingOutputTargetCount: age ? 1 : 0
    })
  })
  const add = (index: number, pixels = 1_000_000) => {
    const identity = {
      projectId: 'project-' + index,
      workspaceId: 'main',
      blockId: 'same-name',
      sessionId: 'session-' + index,
      runId: 'run-' + index,
      generation: 1
    }
    const diagnostics = {
      rendererState: 'webgl' as 'webgl' | 'dom',
      pendingOutputBytes: 0,
      scrollbackCells: 100_000
    }
    const surface: TerminalSurface = {
      retain: () => true,
      attach: vi.fn(),
      detach: vi.fn(),
      dispose: vi.fn(),
      park: vi.fn(),
      clearSearch: vi.fn(),
      find: vi.fn(),
      focus: vi.fn(),
      getDiagnostics: () => diagnostics,
      isBracketedPasteMode: () => false,
      isOutputSettled: () => true,
      onOutputSettled: () => () => undefined,
      restore: vi.fn(),
      setScrollbackRows: vi.fn(),
      setResizeSuspended: vi.fn(),
      write: vi.fn(),
      rasterTarget: {
        getRasterCost: () => pixels,
        getRasterPriority: () => 'visible',
        getRasterScale: () => 1,
        setRasterScale: vi.fn()
      }
    }
    const { viewId } = registry.create(identity, () => surface)
    const detach = vi.fn(async () => undefined)
    return {
      identity,
      surface,
      viewId,
      detach,
      diagnostics,
      hide: () => registry.retain(viewId, { detach, onInput: vi.fn() })
    }
  }
  return {
    add,
    registry,
    stall: (ms: number) => {
      age = ms
    },
    hideMany: (count: number, offset = 0) =>
      Array.from({ length: count }, (_, i) => {
        const view = add(i + offset)
        view.hide()
        return view
      })
  }
}

describe('adaptive background terminal retention', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps ten online leases beyond five minutes while healthy, expires parked projections', async () => {
    const { registry, hideMany, add } = setup()
    registry.updateMemoryPressure(normal)
    const views = hideMany(10)
    const offline = add(100)
    registry.release(offline.viewId, { retain: true })
    for (let i = 0; i < 65; i++) {
      await vi.advanceTimersByTimeAsync(5_000)
      registry.updateMemoryPressure(normal)
    }
    expect(offline.surface.dispose).toHaveBeenCalledOnce()
    for (const view of views) {
      const resumed = registry.create(view.identity, () => {
        throw new Error('unexpected rebuild')
      })
      expect(resumed.viewId).toBe(view.viewId)
      expect(resumed.retained).toBe(true)
    }
    registry.disposeAll()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('accounts for changing history, raster size and foreground demand, without evicting foreground', async () => {
    const { registry, hideMany, add } = setup()
    registry.updateMemoryPressure({ ...normal, memoryGiB: 8 })
    const small = hideMany(8)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(8)
    const foreground = add(12, 18_000_000)
    await vi.advanceTimersByTimeAsync(0)
    const remaining = registry.getDiagnostics().surfaceCount
    expect(remaining).toBeLessThan(9)
    expect(remaining).toBeGreaterThan(1)
    expect(small[0]!.detach).toHaveBeenCalledOnce()
    foreground.diagnostics.scrollbackCells = 12_000_000
    registry.updateMemoryPressure({ ...normal, memoryGiB: 8 })
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(1)
    expect(foreground.surface.dispose).not.toHaveBeenCalled()
    registry.disposeAll()
  })

  it('keeps ten small DOM hosts on a healthy 2 GiB system without charging for nonexistent GPU buffers', async () => {
    const { registry, add } = setup()
    registry.updateMemoryPressure({ ...normal, memoryGiB: 2 })
    const views = Array.from({ length: 10 }, (_, index) => {
      const view = add(index, 8_000_000)
      view.diagnostics.rendererState = 'dom'
      view.diagnostics.scrollbackCells = 200_000
      if (index >= 3) view.hide()
      return view
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics()).toMatchObject({ surfaceCount: 10, webglSurfaceCount: 0 })
    registry.updateMemoryPressure({ ...warning, memoryGiB: 2 })
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBeLessThan(10)
    for (const view of views.slice(0, 3)) expect(view.surface.dispose).not.toHaveBeenCalled()
    registry.disposeAll()
  })

  it('shrinks even without navigation, sheds only inactive leases on critical and waits for sustained recovery', async () => {
    const { registry, hideMany, add } = setup()
    registry.updateMemoryPressure(normal)
    hideMany(13)
    const foreground = add(55)
    await vi.advanceTimersByTimeAsync(0)
    const healthy = registry.getDiagnostics().surfaceCount
    registry.updateMemoryPressure(warning)
    await vi.advanceTimersByTimeAsync(0)
    const reduced = registry.getDiagnostics().surfaceCount
    expect(reduced).toBeLessThan(healthy)
    expect(reduced).toBeGreaterThan(1)
    registry.updateMemoryPressure(critical)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(1)
    expect(foreground.surface.dispose).not.toHaveBeenCalled()
    registry.updateMemoryPressure(normal)
    hideMany(1, 60)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(1)
    for (let i = 0; i < 5; i++) registry.updateMemoryPressure(normal)
    hideMany(9, 100)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(10)
    registry.disposeAll()
  })

  it('keeps existing GPU contexts on rapid returns until a returning grid actually promotes', async () => {
    const { registry, add } = setup()
    registry.updateMemoryPressure(normal)
    const gpuCount = () => registry.getDiagnostics().webglSurfaceCount
    const views = Array.from({ length: 15 }, (_, index) => {
      const view = add(index)
      const release = vi.fn<(reserve: () => void) => boolean>(() => {
        view.diagnostics.rendererState = 'dom'
        return true
      })
      view.surface.releaseBackgroundGraphics = release
      view.hide()
      return { ...view, release }
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(gpuCount()).toBe(14)
    const returning = views.find((view) => view.diagnostics.rendererState === 'dom')!
    for (let i = 0; i < 3; i++) {
      expect(registry.create(returning.identity, () => returning.surface).retained).toBe(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(gpuCount()).toBe(14)
      if (i < 2) returning.hide()
    }
    const [reserve] = returning.release.mock.calls[0]!
    reserve()
    expect(gpuCount()).toBe(13)
    returning.diagnostics.rendererState = 'webgl'
    expect(gpuCount()).toBe(14)
    for (const view of views) expect(view.detach).not.toHaveBeenCalled()
    registry.disposeAll()
  })

  it('trades only background graphics for live leases and bounds even lightweight views', async () => {
    const { registry, add } = setup()
    registry.updateMemoryPressure(normal)
    const open = (i: number) => {
      const view = add(i)
      view.surface.releaseBackgroundGraphics = vi.fn(() => {
        view.diagnostics.rendererState = 'dom'
        return true
      })
      return view
    }
    const foreground = open(100)
    const warm = Array.from({ length: 15 }, (_, i) => open(i))
    for (const view of warm) view.hide()
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics()).toMatchObject({ surfaceCount: 16, webglSurfaceCount: 14 })
    expect(foreground.surface.releaseBackgroundGraphics).not.toHaveBeenCalled()
    for (const view of warm) expect(view.detach).not.toHaveBeenCalled()
    registry.updateMemoryPressure(warning)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().webglSurfaceCount).toBeLessThan(14)
    expect(registry.getDiagnostics().surfaceCount).toBe(16)
    const resumed = registry.create(warm[0]!.identity, () => {
      throw new Error('rebuilt')
    })
    expect(resumed.viewId).toBe(warm[0]!.viewId)
    for (let i = 15; i < 95; i++) open(i).hide()
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBeLessThanOrEqual(32)
    expect(resumed.surface.dispose).not.toHaveBeenCalled()
    registry.disposeAll()
  })

  it('falls back when heartbeats stop and still releases expired live streams exactly once', async () => {
    const { registry, hideMany } = setup()
    registry.updateMemoryPressure(normal)
    const views = hideMany(10)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(registry.getDiagnostics().surfaceCount).toBe(6)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(registry.getDiagnostics().surfaceCount).toBe(0)
    registry.disposeAll()
    for (const view of views) expect(view.detach).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('releases only graphics after five minutes of warning when live buffers still fit', async () => {
    const { registry, add } = setup()
    registry.updateMemoryPressure(warning)
    const live = add(1)
    live.surface.releaseBackgroundGraphics = vi.fn(() => {
      live.diagnostics.rendererState = 'dom'
      return true
    })
    live.hide()
    for (let tick = 0; tick < 62; tick++) {
      await vi.advanceTimersByTimeAsync(5_000)
      registry.updateMemoryPressure(warning)
    }
    expect(live.surface.releaseBackgroundGraphics).toHaveBeenCalledOnce()
    expect(live.detach).not.toHaveBeenCalled()
    expect(
      registry.create(live.identity, () => {
        throw new Error('rebuilt')
      }).viewId
    ).toBe(live.viewId)
    registry.disposeAll()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cannot treat stale or unreadable pressure as recovery from critical', async () => {
    const { registry, hideMany } = setup()
    registry.updateMemoryPressure(critical)
    await vi.advanceTimersByTimeAsync(21_000)
    hideMany(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(0)
    registry.updateMemoryPressure(normal)
    registry.updateMemoryPressure(normal)
    for (let i = 0; i < 4; i++) registry.updateMemoryPressure({ level: 'unknown', memoryGiB: 0 })
    registry.updateMemoryPressure(normal)
    hideMany(1, 5)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(0)
    registry.updateMemoryPressure(normal)
    registry.updateMemoryPressure(normal)
    hideMany(1, 10)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(1)
    registry.disposeAll()
  })

  it('does not detach a new lease when a previous view reports a late restore', async () => {
    const { registry, add } = setup()
    let report!: () => void
    const old = add(1)
    old.surface.retain = (handlers) => {
      report = handlers.onRestoreRequired
      return true
    }
    old.hide()
    registry.forget(old.identity)
    const live = add(1)
    live.hide()
    report()
    await vi.advanceTimersByTimeAsync(0)
    expect(old.detach).toHaveBeenCalledOnce()
    expect(live.detach).not.toHaveBeenCalled()
    expect(
      registry.create(live.identity, () => {
        throw new Error('rebuilt')
      }).viewId
    ).toBe(live.viewId)
    registry.disposeAll()
  })

  it('limits background parsing work even for light DOM surfaces when output stalls persist', async () => {
    const { registry, hideMany, stall } = setup()
    registry.updateMemoryPressure(normal)
    const views = hideMany(14)
    for (const view of views) {
      view.diagnostics.rendererState = 'dom'
      view.surface.releaseBackgroundGraphics = vi.fn(() => true)
    }
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(14)
    stall(1_500)
    registry.updateMemoryPressure(normal)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(14)
    registry.updateMemoryPressure(normal)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBeLessThanOrEqual(6)
    stall(0)
    registry.updateMemoryPressure(normal)
    hideMany(3, 25)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBeLessThanOrEqual(6)
    registry.disposeAll()
  })

  it('backs off on sustained output stalls, not on a single busy frame, and bounds large machines', async () => {
    const { registry, hideMany, stall } = setup()
    const ample = { ...normal, memoryGiB: 64 }
    registry.updateMemoryPressure(ample)
    hideMany(100)
    await vi.advanceTimersByTimeAsync(0)
    const peak = registry.getDiagnostics().surfaceCount
    expect(peak).toBeGreaterThanOrEqual(10)
    expect(peak).toBeLessThanOrEqual(16)
    stall(1_200)
    registry.updateMemoryPressure(ample)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBe(peak)
    registry.updateMemoryPressure(ample)
    await vi.advanceTimersByTimeAsync(0)
    expect(registry.getDiagnostics().surfaceCount).toBeLessThan(peak)
    registry.disposeAll()
  })
})
