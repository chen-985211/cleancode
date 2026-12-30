import type { ElectronApplication } from 'playwright'
import {
  readElectronAppPath,
  setElectronContentSize,
  setElectronWindowSize,
  waitForElectronWindowSize
} from '../../support/e2eWindow'

describe('native Electron window setup', () => {
  afterEach(() => vi.useRealTimers())

  it('reads the actual application path after losing a startup response', async () => {
    vi.useFakeTimers()
    const getAppPath = vi.fn(() => '/build/actual')
    const evaluate = vi
      .fn(async (action) => action({ app: { getAppPath } }))
      .mockRejectedValueOnce(new Error('Execution context was destroyed'))
    const result = readElectronAppPath({ evaluate } as unknown as ElectronApplication)
    await Promise.all([
      expect(result).resolves.toBe('/build/actual'),
      vi.advanceTimersByTimeAsync(5000)
    ])
    expect(evaluate).toHaveBeenCalledTimes(2)
    expect(getAppPath).toHaveBeenCalledOnce()
  })

  it('fails setup if the application context never returns', async () => {
    vi.useFakeTimers()
    const evaluate = vi.fn().mockRejectedValue(new Error('Execution context was destroyed'))
    const result = readElectronAppPath({ evaluate } as unknown as ElectronApplication)
    await Promise.all([
      expect(result).rejects.toThrow('application path'),
      vi.advanceTimersByTimeAsync(5000)
    ])
  })

  it('does not retry unrelated application errors', async () => {
    const error = new Error('Electron process exited')
    const evaluate = vi.fn().mockRejectedValue(error)
    await expect(readElectronAppPath({ evaluate } as unknown as ElectronApplication)).rejects.toBe(
      error
    )
    expect(evaluate).toHaveBeenCalledOnce()
  })

  it('observes the restored window across startup without setting its size', async () => {
    vi.useFakeTimers()
    const setSize = vi.fn()
    const getSize = vi.fn().mockReturnValueOnce([1024, 720]).mockReturnValue([1000, 700])
    const BrowserWindow = { getAllWindows: () => [{ setSize, getSize }] }
    const evaluate = vi
      .fn(async (action) => action({ BrowserWindow }))
      .mockRejectedValueOnce(new Error('Execution context was destroyed'))
    const result = waitForElectronWindowSize({ evaluate } as unknown as ElectronApplication, {
      width: 1000,
      height: 700
    })
    await Promise.all([
      expect(result).resolves.toEqual([1000, 700]),
      vi.advanceTimersByTimeAsync(5000)
    ])
    expect(getSize).toHaveBeenCalledTimes(2)
    expect(setSize).not.toHaveBeenCalled()
  })

  it('rejects a restored window even one pixel larger than expected', async () => {
    vi.useFakeTimers()
    const evaluate = vi.fn().mockResolvedValue([1001, 700])
    const result = waitForElectronWindowSize({ evaluate } as unknown as ElectronApplication, {
      width: 1000,
      height: 700
    })
    const assertion = expect(result).rejects.toThrow('Electron window size 1000x700')
    await Promise.all([assertion, vi.advanceTimersByTimeAsync(5000)])
  })

  it('checks the exact outer size after a lost resize response without resizing twice', async () => {
    vi.useFakeTimers()
    const setSize = vi.fn()
    const getSize = vi.fn().mockReturnValueOnce([1016, 739]).mockReturnValue([1000, 700])
    const BrowserWindow = { getAllWindows: () => [{ setSize, getSize }] }
    const evaluate = vi.fn(async (action, size) => {
      const result = action({ BrowserWindow }, size)
      if (size) throw new Error('Execution context was destroyed')
      return result
    })
    const result = setElectronWindowSize({ evaluate } as unknown as ElectronApplication, {
      width: 1000,
      height: 700
    })
    await Promise.all([expect(result).resolves.toBeUndefined(), vi.advanceTimersByTimeAsync(5000)])
    expect(setSize).toHaveBeenCalledExactlyOnceWith(1000, 700)
    expect(getSize).toHaveBeenCalledTimes(2)
  })

  it('accepts a lost evaluation response only when the native size was applied', async () => {
    const evaluate = vi
      .fn()
      .mockRejectedValueOnce(new Error('Execution context was destroyed'))
      .mockResolvedValue([2200, 1400])

    await setElectronContentSize({ evaluate } as unknown as ElectronApplication, {
      width: 2200,
      height: 1400
    })

    expect(evaluate).toHaveBeenCalledTimes(2)
    expect(evaluate.mock.calls[0]![1]).toEqual({ width: 2200, height: 1400 })
    expect(evaluate.mock.calls[1]).toHaveLength(1)
  })

  it('still fails if the native window never reaches the requested size', async () => {
    vi.useFakeTimers()
    const evaluate = vi
      .fn()
      .mockRejectedValueOnce(new Error('Execution context was destroyed'))
      .mockResolvedValue([1200, 900])
    const result = setElectronContentSize({ evaluate } as unknown as ElectronApplication, {
      width: 2200,
      height: 1400
    })
    const assertion = expect(result).rejects.toThrow('Electron content size 2200x1400')

    await Promise.all([assertion, vi.advanceTimersByTimeAsync(5000)])
    expect(evaluate.mock.calls.filter((call) => call.length === 2)).toHaveLength(1)
  })

  it('accepts the extra native frame extent reported by Windows', async () => {
    vi.useFakeTimers()
    const evaluate = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue([2216, 1439])
    const result = setElectronContentSize({ evaluate } as unknown as ElectronApplication, {
      width: 2200,
      height: 1400
    })

    await Promise.all([expect(result).resolves.toBeUndefined(), vi.advanceTimersByTimeAsync(5000)])
    expect(evaluate).toHaveBeenCalledTimes(2)
  })

  it('propagates other mutation errors without retrying or observing', async () => {
    const error = new Error('BrowserWindow is destroyed')
    const evaluate = vi.fn().mockRejectedValue(error)

    await expect(
      setElectronContentSize({ evaluate } as unknown as ElectronApplication, {
        width: 2200,
        height: 1400
      })
    ).rejects.toBe(error)
    expect(evaluate).toHaveBeenCalledOnce()
  })
})
