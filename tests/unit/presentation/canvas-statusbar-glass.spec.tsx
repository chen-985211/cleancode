import { render } from '@testing-library/react'

import { CanvasStatusbarGlass } from '../../../src/presentation/app-shell/workbench/CanvasStatusbarGlass'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('canvas statusbar glass surface', () => {
  it('never exposes an empty resource URL while the lens map is being measured', () => {
    const { container } = render(<CanvasStatusbarGlass />)
    const href = container.querySelector('feImage')?.getAttribute('href')

    expect(href).toBeTruthy()
    expect(() => new URL(href!)).not.toThrow()
  })

  it('stretches the current texture through reversals and reuses both exact endpoint sizes', async () => {
    const glass = mountMeasuredGlass(false)
    const expanded = glass.href()
    await glass.move('closing', 140)
    await glass.move('opening', 125)
    await glass.move('closing', 155)
    expect(glass.href()).toBe(expanded)
    expect(glass.encode).toHaveBeenCalledTimes(1)

    await glass.move('collapsed', 160, false)
    const collapsed = glass.href()
    expect(collapsed).not.toBe(expanded)
    await glass.move('opening', 130)
    await glass.move('expanded', 120)
    expect(glass.href()).toBe(expanded)
    await glass.move('collapsed', 160)
    expect(glass.href()).toBe(collapsed)
    expect(glass.encode).toHaveBeenCalledTimes(2)

    await glass.move('collapsed', 180)
    expect(glass.href()).not.toBe(collapsed)
    expect(glass.encode).toHaveBeenCalledTimes(3)
  })

  it('only generates a texture when transparency is enabled, including live preference changes', async () => {
    const glass = mountMeasuredGlass(true)
    await glass.move('collapsed', 160)
    expect(glass.encode).not.toHaveBeenCalled()
    await glass.reduce(false)
    expect(glass.encode).toHaveBeenCalledOnce()
    await glass.reduce(true)
    await glass.move('expanded', 120)
    expect(glass.encode).toHaveBeenCalledOnce()
    await glass.reduce(false)
    expect(glass.encode).toHaveBeenCalledTimes(2)
  })

  it('shares a texture through drawer reversals and waits for both sidebar motions to settle', async () => {
    const glass = mountMeasuredGlass(false)
    const initial = glass.href()
    await glass.drawer('moving', 100)
    await glass.drawer('moving', 110)
    await glass.move('closing', 130)
    await glass.drawer('open', 140, false)
    expect(glass.href()).toBe(initial)
    expect(glass.encode).toHaveBeenCalledTimes(1)
    await glass.move('collapsed', 140, false)
    expect(glass.href()).not.toBe(initial)
    expect(glass.encode).toHaveBeenCalledTimes(2)
    await glass.drawer('moving', 150)
    await glass.move('expanded', 120)
    await glass.drawer(undefined, 120, false)
    expect(glass.href()).toBe(initial)
    expect(glass.encode).toHaveBeenCalledTimes(2)
  })

  it('releases resize observation and cancels a pending lens update on unmount', () => {
    const observer = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() }
    let resize: ResizeObserverCallback = () => undefined
    vi.stubGlobal('CSS', { supports: () => true })
    vi.stubGlobal(
      'ResizeObserver',
      vi.fn(function (callback: ResizeObserverCallback) {
        resize = callback
        return observer
      })
    )
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(17)
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame')

    const { unmount } = render(<CanvasStatusbarGlass />)
    resize([], observer)
    unmount()

    expect(observer.disconnect).toHaveBeenCalledOnce()
    expect(cancelFrame).toHaveBeenCalledWith(17)
  })
})

function mountMeasuredGlass(reducedTransparency: boolean) {
  vi.useFakeTimers()
  let width = 120
  let notifyResize = () => {}
  const preference = Object.assign(new EventTarget(), { matches: reducedTransparency })
  vi.stubGlobal('CSS', { supports: () => true })
  vi.stubGlobal('matchMedia', () => preference)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notifyResize = callback
      }
      observe() {}
      disconnect() {}
    }
  )
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(16)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: vi.fn()
  } as unknown as CanvasRenderingContext2D)
  const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    return `data:image/png;base64,${this.width}`
  })
  const { container } = render(
    <div className="app-shell">
      <footer className="app-shell__statusbar" data-project-sidebar-motion-state="expanded">
        <CanvasStatusbarGlass />
      </footer>
    </div>
  )
  const flush = async () => {
    await Promise.resolve()
    vi.advanceTimersToNextFrame()
  }
  return {
    encode,
    href: () => container.querySelector('feImage')!.getAttribute('href'),
    drawer: async (layout: 'moving' | 'open' | undefined, newWidth: number, resize = true) => {
      width = newWidth
      const shell = container.querySelector<HTMLElement>('.app-shell')!
      if (layout) shell.dataset.todoDrawerLayout = layout
      else delete shell.dataset.todoDrawerLayout
      if (resize) notifyResize()
      await flush()
    },
    move: async (state: string, newWidth: number, resize = true) => {
      width = newWidth
      container.querySelector('footer')!.dataset.projectSidebarMotionState = state
      if (resize) notifyResize()
      await flush()
    },
    reduce: async (matches: boolean) => {
      preference.matches = matches
      preference.dispatchEvent(new Event('change'))
      await flush()
    }
  }
}
