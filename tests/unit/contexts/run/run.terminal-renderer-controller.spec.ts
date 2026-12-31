import { TerminalRendererController } from '../../../../src/contexts/run/presentation/terminal-surface/terminalRendererController'

describe('terminal renderer controller', () => {
  it('promotes a lightweight view only after it stays visible and cancels an in-flight promotion', async () => {
    vi.useFakeTimers()
    try {
      const createAddon = () => ({
        dispose: vi.fn(),
        onContextLoss: vi.fn(() => ({ dispose: vi.fn() })),
        setRasterScale: vi.fn()
      })
      const first = createAddon()
      const late = createAddon()
      const final = createAddon()
      const load = vi
        .fn(async () => final)
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(late)
      const controller = new TerminalRendererController({
        loadAddon: load,
        scheduleRefresh: (f) => f()
      })
      const terminal = { loadAddon: vi.fn(), refresh: vi.fn(), rows: 24 }
      const notify = vi.fn()
      const reserve = vi.fn()
      await controller.activate(terminal)
      expect(controller.releaseBackgroundGraphics(reserve)).toBe(true)
      expect(first.dispose).toHaveBeenCalledOnce()
      expect(controller.hasProvisionalGrid).toBe(true)
      controller.resumeGraphics(notify)
      vi.advanceTimersByTime(200)
      controller.cancelPromotion()
      vi.advanceTimersByTime(500)
      expect(notify).not.toHaveBeenCalled()
      expect(controller.state).toBe('dom')
      controller.resumeGraphics(notify)
      vi.advanceTimersByTime(300)
      expect(notify).toHaveBeenCalledOnce()
      expect(controller.needsPromotion).toBe(true)
      const started = controller.activate(terminal)
      controller.cancelPromotion()
      await started
      expect(late.dispose).toHaveBeenCalledOnce()
      expect(reserve).not.toHaveBeenCalled()
      expect(controller.hasProvisionalGrid).toBe(true)
      expect(terminal.loadAddon).toHaveBeenCalledOnce()

      const stopWaiting = vi.fn()
      const onRender = vi.fn<(listener: () => void) => { dispose(): void }>(() => ({
        dispose: stopWaiting
      }))
      controller.resumeGraphics(notify)
      vi.advanceTimersByTime(300)
      await controller.activateXterm({
        ...terminal,
        modes: { synchronizedOutputMode: true },
        onRender
      } as unknown as Parameters<typeof controller.activateXterm>[0])
      expect(controller.needsPromotion).toBe(false)
      expect(controller.hasProvisionalGrid).toBe(true)
      expect(onRender).toHaveBeenCalledOnce()
      expect(reserve).not.toHaveBeenCalled()
      controller.cancelPromotion()
      expect(stopWaiting).toHaveBeenCalledOnce()
      onRender.mock.calls[0]![0]()
      expect(controller.needsPromotion).toBe(false)

      controller.resumeGraphics(notify)
      vi.advanceTimersByTime(300)
      await controller.activate(terminal)
      expect(controller.hasProvisionalGrid).toBe(false)
      expect(controller.needsPromotion).toBe(false)
      expect(controller.state).toBe('webgl')
      expect(terminal.loadAddon).toHaveBeenLastCalledWith(final)
      expect(reserve).toHaveBeenCalledOnce()
      expect(reserve.mock.invocationCallOrder[0]!).toBeLessThan(
        terminal.loadAddon.mock.invocationCallOrder[1]!
      )
      controller.dispose()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['images', 'failure', 'dispose'])(
    'keeps DOM authoritative after %s during deferred promotion',
    async (kind) => {
      vi.useFakeTimers()
      try {
        const addon = {
          dispose: vi.fn(),
          onContextLoss: vi.fn(() => ({ dispose: vi.fn() })),
          setRasterScale: vi.fn()
        }
        const loadAddon = vi
          .fn(async () => addon)
          .mockResolvedValueOnce(addon)
          .mockRejectedValueOnce(new Error('busy'))
        const controller = new TerminalRendererController({
          loadAddon,
          scheduleRefresh: (f) => f()
        })
        const terminal = { loadAddon: vi.fn(), refresh: vi.fn(), rows: 30 }
        await controller.activate(terminal)
        controller.releaseBackgroundGraphics(vi.fn())
        const notify = vi.fn()
        controller.resumeGraphics(notify)
        if (kind === 'images') controller.useDomForImages()
        if (kind === 'dispose') controller.dispose()
        vi.advanceTimersByTime(500)
        if (kind === 'failure') {
          await controller.activate(terminal)
          notify.mockClear()
        }
        controller.resumeGraphics(notify)
        vi.advanceTimersByTime(500)
        expect(notify).not.toHaveBeenCalled()
        expect(controller.state).toBe('dom')
        expect(controller.needsPromotion).toBe(false)
        if (kind !== 'dispose') expect(controller.hasProvisionalGrid).toBe(false)
        controller.dispose()
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    }
  )

  it('activates high-performance rendering and falls back after context loss', async () => {
    let loseContext: () => void = () => undefined
    const addon = {
      dispose: vi.fn(),
      setRasterScale: vi.fn(),
      onContextLoss: vi.fn((listener: () => void) => {
        loseContext = listener
        return { dispose: vi.fn() }
      })
    }
    const terminal = { loadAddon: vi.fn(), refresh: vi.fn(), rows: 24 }
    const states: string[] = []
    const controller = new TerminalRendererController({
      loadAddon: async () => addon,
      onStateChange: (state) => states.push(state),
      scheduleRefresh: (refresh) => refresh()
    })

    await controller.activate(terminal)
    loseContext()

    expect(terminal.loadAddon).toHaveBeenCalledWith(addon)
    expect(addon.dispose).toHaveBeenCalledTimes(1)
    expect(terminal.refresh).toHaveBeenCalledTimes(2)
    expect(terminal.refresh).toHaveBeenLastCalledWith(0, 23)
    expect(states).toEqual(['webgl', 'dom'])
    expect(controller.state).toBe('dom')
  })

  it('stays on the base renderer when loading fails and ignores a late addon after disposal', async () => {
    const failedStates: string[] = []
    const failed = new TerminalRendererController({
      loadAddon: async () => Promise.reject(new Error('unsupported')),
      onStateChange: (state) => failedStates.push(state)
    })

    await failed.activate({ loadAddon: vi.fn(), refresh: vi.fn(), rows: 24 })

    expect(failed.state).toBe('dom')
    expect(failedStates).toEqual([])

    let resolveAddon: (addon: {
      dispose(): void
      setRasterScale(scale: number): void
      onContextLoss(listener: () => void): { dispose(): void }
    }) => void = () => undefined
    const addon = { dispose: vi.fn(), setRasterScale: vi.fn(), onContextLoss: vi.fn() }
    const pending = new TerminalRendererController({
      loadAddon: () => new Promise((resolve) => (resolveAddon = resolve)),
      onStateChange: vi.fn()
    })
    const activation = pending.activate({ loadAddon: vi.fn(), refresh: vi.fn(), rows: 24 })
    pending.dispose()
    resolveAddon(addon)
    await activation

    expect(addon.dispose).toHaveBeenCalledTimes(1)
  })

  it('applies only the latest raster scale without resizing the terminal grid', async () => {
    const addon = {
      dispose: vi.fn(),
      onContextLoss: vi.fn(() => ({ dispose: vi.fn() })),
      setRasterScale: vi.fn()
    }
    const terminal = { loadAddon: vi.fn(), refresh: vi.fn(), rows: 24 }
    const controller = new TerminalRendererController({ loadAddon: async () => addon })

    controller.setRasterScale(1.25)
    controller.setRasterScale(1.5)
    await controller.activate(terminal)

    expect(addon.setRasterScale).toHaveBeenCalledOnce()
    expect(addon.setRasterScale).toHaveBeenCalledWith(1.5)
    expect(addon.setRasterScale.mock.invocationCallOrder[0]).toBeLessThan(
      terminal.loadAddon.mock.invocationCallOrder[0]!
    )

    controller.setRasterScale(1.5)
    controller.setRasterScale(1.75)

    expect(addon.setRasterScale).toHaveBeenCalledTimes(2)
    expect(addon.setRasterScale).toHaveBeenLastCalledWith(1.75)
    expect(terminal.refresh).not.toHaveBeenCalled()
  })

  it('keeps the previous scale retryable when a live renderer rejects an upgrade', async () => {
    const addon = {
      dispose: vi.fn(),
      onContextLoss: vi.fn(() => ({ dispose: vi.fn() })),
      setRasterScale: vi.fn()
    }
    const controller = new TerminalRendererController({ loadAddon: async () => addon })
    await controller.activate({ loadAddon: vi.fn(), refresh: vi.fn(), rows: 24 })
    addon.setRasterScale.mockClear()
    addon.setRasterScale.mockImplementationOnce(() => {
      throw new Error('texture allocation failed')
    })

    expect(() => controller.setRasterScale(1.75)).toThrow('texture allocation failed')
    controller.setRasterScale(1.75)

    expect(addon.setRasterScale).toHaveBeenCalledTimes(2)
  })
})
