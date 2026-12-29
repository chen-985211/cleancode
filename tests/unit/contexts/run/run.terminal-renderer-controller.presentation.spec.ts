import { TerminalRendererController } from '../../../../src/contexts/run/presentation/terminal-surface/terminalRendererController'

describe('terminal renderer resources', () => {
  it('installs a fresh addon in the current idle turn when its code is already loaded', async () => {
    const first = new TerminalRendererController()
    const second = new TerminalRendererController()
    const loadAddon = vi.fn()
    const host = { loadAddon, refresh: vi.fn(), rows: 24 }
    await first.activate(host)
    expect(first.state).toBe('webgl')

    const activation = second.activate(host)
    await Promise.resolve()
    expect(loadAddon).toHaveBeenCalledTimes(2)
    expect(loadAddon.mock.calls[0]![0]).not.toBe(loadAddon.mock.calls[1]![0])
    await activation
    first.dispose()
    second.dispose()
  })

  it('releases only the disposed renderer’s context after removing its loss handler', async () => {
    const element = document.createElement('div')
    const view = document.createElement('canvas')
    const other = document.createElement('canvas')
    const untouched = vi.spyOn(other, 'getContext')
    const unsubscribe = vi.fn()
    const loseContext = vi.fn()
    const getExtension = vi.fn(() => ({ loseContext }))
    Object.defineProperty(view, 'getContext', {
      value: () => ({ getExtension, isContextLost: () => false })
    })
    const addon = {
      dispose: vi.fn(() => view.remove()),
      onContextLoss: () => ({ dispose: unsubscribe }),
      setRasterScale: vi.fn()
    }
    element.append(other)
    const controller = new TerminalRendererController({ loadAddon: async () => addon })
    const host = { element, loadAddon: () => element.append(view), refresh: vi.fn(), rows: 24 }
    await controller.activate(host)
    expect(loseContext).not.toHaveBeenCalled()
    controller.useDomForImages()
    controller.dispose()
    expect(getExtension).toHaveBeenCalledWith('WEBGL_lose_context')
    expect(loseContext).toHaveBeenCalledOnce()
    expect(unsubscribe).toHaveBeenCalledBefore(addon.dispose)
    expect(addon.dispose).toHaveBeenCalledBefore(loseContext)
    expect(untouched).not.toHaveBeenCalled()
  })
})
