// @vitest-environment node
import { EventEmitter } from 'node:events'
import { bindWindowMemoryPressure } from '../../../src/platform/electron-main/resource-pressure/windowMemoryPressure'

describe('window pressure monitoring', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const windowContents = () =>
    Object.assign(new EventEmitter(), { isDestroyed: () => false, send: vi.fn() })

  it('samples after load, sends coarse heartbeats and stops on destruction', async () => {
    const contents = windowContents()
    const read = vi.fn(async () => ({ level: 'normal' as const, memoryGiB: 16 }))
    bindWindowMemoryPressure(contents, read)
    expect(read).not.toHaveBeenCalled()
    contents.emit('did-finish-load')
    await vi.advanceTimersByTimeAsync(0)
    expect(contents.send).toHaveBeenCalledWith('cleancode:memory-pressure', {
      level: 'normal',
      memoryGiB: 16
    })
    contents.emit('did-finish-load')
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBe(1)
    const n = read.mock.calls.length
    await vi.advanceTimersByTimeAsync(5_000)
    expect(read.mock.calls.length).toBeGreaterThan(n)
    contents.emit('destroyed')
    expect(vi.getTimerCount()).toBe(0)
    expect(contents.listenerCount('did-finish-load')).toBe(0)
  })

  it('does not overlap slow reads or send after the window is gone', async () => {
    const contents = windowContents()
    let finish!: () => void
    const pending = new Promise<void>((resolve) => {
      finish = resolve
    })
    const read = vi.fn(async () => {
      await pending
      return { level: 'normal' as const, memoryGiB: 8 }
    })
    bindWindowMemoryPressure(contents, read)
    contents.emit('did-finish-load')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(read).toHaveBeenCalledOnce()
    contents.emit('destroyed')
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(contents.send).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('recovers after a failed reading without exposing native errors', async () => {
    const contents = windowContents()
    const read = vi.fn(async () => ({ level: 'warning' as const, memoryGiB: 8 }))
    read.mockRejectedValueOnce(new Error('not accessible'))
    bindWindowMemoryPressure(contents, read)
    contents.emit('did-finish-load')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(contents.send.mock.calls[0]).toEqual([
      'cleancode:memory-pressure',
      { level: 'unknown', memoryGiB: 0 }
    ])
    expect(contents.send).toHaveBeenLastCalledWith('cleancode:memory-pressure', {
      level: 'warning',
      memoryGiB: 8
    })
    contents.emit('destroyed')
  })

  it('survives the frame being replaced between measurement and delivery', async () => {
    const contents = windowContents()
    contents.send.mockImplementationOnce(() => {
      throw new Error('frame gone')
    })
    const read = vi.fn(async () => ({ level: 'critical' as const, memoryGiB: 16 }))
    bindWindowMemoryPressure(contents, read, () => {
      throw new Error('metrics unavailable')
    })
    contents.emit('did-finish-load')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(contents.send).toHaveBeenCalledTimes(2)
    expect(contents.send).toHaveBeenLastCalledWith('cleancode:memory-pressure', {
      level: 'critical',
      memoryGiB: 16
    })
    contents.emit('destroyed')
    expect(vi.getTimerCount()).toBe(0)
  })
})
