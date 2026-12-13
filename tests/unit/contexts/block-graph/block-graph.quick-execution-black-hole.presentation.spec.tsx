import { act, render } from '@testing-library/react'
import { QuickExecutionBlackHole } from '../../../../src/contexts/block-graph/presentation/components/QuickExecutionBlackHole'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it.each(['cancel', 'ready', 'failure'])(
  'keeps the drop target available during compilation and releases GPU resources (%s)',
  (outcome) => {
    vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame'] })
    let ready = false
    const release = vi.fn()
    const gl = {
      LINK_STATUS: 1,
      createProgram: () => ({}),
      createShader: () => ({}),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      attachShader: vi.fn(),
      deleteShader: vi.fn(),
      linkProgram: vi.fn(),
      getExtension: (name: string) =>
        name === 'KHR_parallel_shader_compile'
          ? { COMPLETION_STATUS_KHR: 2 }
          : { loseContext: release },
      getProgramParameter: (_: unknown, property: number) => {
        if (property === gl.LINK_STATUS && !ready) throw new Error('Blocked on shader compilation')
        return ready && (property !== gl.LINK_STATUS || outcome === 'ready')
      },
      isContextLost: () => release.mock.calls.length > 0,
      useProgram: vi.fn(),
      getUniformLocation: () => ({}),
      uniform2f: vi.fn(),
      drawArrays: vi.fn(),
      deleteProgram: vi.fn()
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      gl as unknown as WebGL2RenderingContext
    )
    const frame = () =>
      act(() => {
        vi.advanceTimersToNextFrame()
      })
    const { container, rerender, unmount } = render(<QuickExecutionBlackHole active={false} />)
    const visual = container.querySelector('[data-quick-execution-black-hole]')
    frame()
    expect(visual).toHaveAttribute('data-quick-execution-black-hole', 'static')
    expect(gl.drawArrays).not.toHaveBeenCalled()
    if (outcome !== 'cancel') {
      ready = true
      frame()
      expect(visual).toHaveAttribute(
        'data-quick-execution-black-hole',
        outcome === 'ready' ? 'webgl' : 'static'
      )
    }
    if (outcome === 'ready') {
      frame()
      const previous = gl.uniform2f.mock.lastCall![1]
      frame()
      const normal = gl.uniform2f.mock.lastCall![1]
      rerender(<QuickExecutionBlackHole active />)
      frame()
      const accelerated = gl.uniform2f.mock.lastCall![1]
      expect(accelerated - normal).toBeGreaterThan(normal - previous)
      expect(accelerated - normal).toBeLessThan((normal - previous) * 2)
      expect(gl.linkProgram).toHaveBeenCalledOnce()
    }
    unmount()
    expect(gl.deleteProgram).toHaveBeenCalledOnce()
    expect(release).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  }
)
