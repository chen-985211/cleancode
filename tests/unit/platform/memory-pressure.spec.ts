// @vitest-environment node
import { readLinuxMemoryPressure } from '../../../src/platform/electron-main/resource-pressure/linuxMemoryPressure'
import {
  darwinMemoryPressure,
  readWindowsMemoryPressure
} from '../../../src/platform/electron-main/resource-pressure/nativeMemoryPressure'
import {
  readMemoryPressure,
  withAppFootprint
} from '../../../src/platform/electron-main/resource-pressure/readMemoryPressure'

const GiB = 1024 ** 3
const MiB = 1024 ** 2
const host = 'MemTotal: 16777216 kB\nMemFree: 100 kB\nMemAvailable: 8388608 kB\n'
const slice = '/sys/fs/cgroup/user.slice'
const group = slice + '/agent.scope'

function linux(files: Record<string, string>) {
  return readLinuxMemoryPressure(async (path) => {
    if (path === '/proc/meminfo' && !(path in files)) return host
    if (files[path] === undefined) throw new Error('unavailable')
    return files[path]
  })
}

describe('native memory pressure observations', () => {
  it.each([
    [1, 'normal'],
    [2, 'warning'],
    [4, 'critical'],
    [0, 'unknown'],
    [42, 'unknown']
  ] as const)(
    'uses the Darwin dispatch level %i even when free pages are low',
    (level, expected) => {
      expect(darwinMemoryPressure(level, 16 * GiB)).toEqual({ level: expected, memoryGiB: 16 })
    }
  )

  function windows(options: {
    low?: boolean
    high?: boolean
    available?: number
    commit?: number
    failQuery?: boolean
  }) {
    const closed: unknown[] = []
    const sample = readWindowsMemoryPressure({
      createNotification: (type) => type + 1,
      queryNotification: (handle, output) => {
        if (options.failQuery) throw new Error('not supported')
        output.writeUInt32LE(Number(handle === 1 ? !!options.low : (options.high ?? true)))
        return 1
      },
      closeHandle: (handle) => closed.push(handle),
      memoryStatus: (status) => {
        expect(status.readUInt32LE(0)).toBe(64)
        for (const [offset, bytes] of [
          [8, 16 * GiB],
          [16, options.available ?? 8 * GiB],
          [24, 32 * GiB],
          [32, options.commit ?? 12 * GiB]
        ] as const)
          status.writeBigUInt64LE(BigInt(bytes), offset)
        return 1
      }
    })
    expect(closed.sort()).toEqual(options.low ? [1] : [1, 2])
    return sample
  }

  it('closes Windows notification handles and respects both commit and physical headroom', () => {
    expect(windows({})).toEqual({ level: 'normal', memoryGiB: 16 })
    expect(windows({ low: true })).toMatchObject({ level: 'critical' })
    expect(windows({ high: false })).toMatchObject({ level: 'warning' })
    expect(windows({ commit: 150 * MiB })).toMatchObject({ level: 'critical' })
    expect(windows({ available: 700 * MiB })).toMatchObject({ level: 'warning' })
    expect(windows({ failQuery: true })).toMatchObject({ level: 'unknown' })
    expect(windows({ failQuery: true, available: 60 * MiB })).toMatchObject({ level: 'critical' })
  })

  it('preserves Windows low-resource signals when other system reads fail', () => {
    const closeHandle = vi.fn()
    const sample = readWindowsMemoryPressure({
      createNotification: (type) => {
        if (type === 1) throw new Error('unavailable')
        return 1
      },
      queryNotification: (_, state) => {
        state.writeUInt32LE(1)
        return 1
      },
      closeHandle,
      memoryStatus: () => {
        throw new Error('unavailable')
      }
    })
    expect(sample.level).toBe('critical')
    expect(closeHandle).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('uses MemAvailable, permits kernels without PSI and never substitutes MemFree', async () => {
    expect(await linux({})).toEqual({ level: 'normal', memoryGiB: 16 })
    expect(await linux({ '/proc/meminfo': 'MemFree: 123000 kB' })).toMatchObject({
      level: 'unknown'
    })
    expect(await linux({ '/proc/meminfo': host.replace('8388608', '200000') })).toMatchObject({
      level: 'critical'
    })
    expect(await linux({ '/proc/meminfo': host.replace('8388608', '950000') })).toMatchObject({
      level: 'warning'
    })
  })

  it('combines Linux PSI stalls with tighter parent and local cgroup v2 limits', async () => {
    const files = {
      '/proc/self/cgroup': '0::/user.slice/agent.scope\n',
      [slice + '/memory.max']: String(4 * GiB),
      [slice + '/memory.current']: String(2 * GiB),
      [group + '/memory.max']: 'max',
      [group + '/memory.current']: String(GiB)
    }
    expect(await linux(files)).toEqual({ level: 'normal', memoryGiB: 4 })
    expect(
      await linux({ ...files, [slice + '/memory.current']: String(4 * GiB - 10 * MiB) })
    ).toMatchObject({ level: 'critical' })
    expect(await linux({ ...files, [group + '/memory.high']: String(GiB + 60 * MiB) })).toEqual({
      level: 'warning',
      memoryGiB: 1
    })
    expect(
      await linux({ ...files, [group + '/memory.pressure']: 'full avg10=3.40 avg60=0.21 total=4' })
    ).toMatchObject({ level: 'critical' })
    expect(
      await linux({ ...files, '/proc/pressure/memory': 'some avg10=2.00 avg60=0.00 total=10' })
    ).toMatchObject({ level: 'warning' })
    expect(await linux({ ...files, [slice + '/memory.current']: 'garbage' })).toMatchObject({
      level: 'unknown'
    })
  })

  it('does not follow a cgroup path outside the mount', async () => {
    const paths: string[] = []
    await readLinuxMemoryPressure(async (path) => {
      paths.push(path)
      if (path === '/proc/self/cgroup') return '0::/../../tmp\n'
      if (path === '/proc/meminfo') return host
      return ''
    })
    expect(paths.filter((path) => path.includes('..') || path.includes('tmp'))).toEqual([])
  })

  it('discounts inactive file cache under a Linux limit but never overrides real stalls', async () => {
    const files = {
      '/proc/self/cgroup': '0::/user.slice/agent.scope\n',
      [group + '/memory.max']: String(4 * GiB),
      [group + '/memory.current']: String(4 * GiB - 10 * MiB),
      [group + '/memory.stat']: 'anon 2388459\ninactive_file ' + GiB + '\nactive_file 100'
    }
    expect(await linux(files)).toEqual({ level: 'normal', memoryGiB: 4 })
    expect(
      await linux({ ...files, [group + '/memory.pressure']: 'full avg10=3.00' })
    ).toMatchObject({ level: 'critical' })
    expect(
      await linux({ ...files, [group + '/memory.stat']: 'inactive_file ' + 8 * GiB })
    ).toMatchObject({ level: 'critical' })
  })

  it('backs off for a large app even before system-wide pressure', () => {
    const ok = { level: 'normal', memoryGiB: 16 } as const
    expect(withAppFootprint(ok, 700 * MiB)).toEqual(ok)
    expect(withAppFootprint(ok, 2600 * MiB).level).toBe('warning')
    expect(withAppFootprint(ok, 4800 * MiB).level).toBe('critical')
    expect(withAppFootprint({ ...ok, level: 'critical' }, 0).level).toBe('critical')
    const degraded = withAppFootprint({ level: 'unknown', memoryGiB: 0 }, 8 * GiB)
    expect(degraded.level).toBe('critical')
    expect(degraded.memoryGiB).toBeGreaterThan(0)
  })

  it.runIf(['darwin', 'linux', 'win32'].includes(process.platform))(
    'reads the real local system without permissions or external commands',
    async () => {
      const pressure = await readMemoryPressure()
      expect(pressure.memoryGiB).toBeGreaterThan(0)
      expect(['normal', 'warning', 'critical']).toContain(pressure.level)
    }
  )

  it.runIf(process.platform === 'win32')(
    'releases the kernel notification handles after repeated native Windows readings',
    async () => {
      const { default: koffi } = await import('koffi')
      const kernel = koffi.load('kernel32.dll')
      const current = kernel.func('void * __stdcall GetCurrentProcess()')()
      const readCount = kernel.func('int __stdcall GetProcessHandleCount(void *, void *)')
      const count = () => {
        const buffer = Buffer.alloc(4)
        if (!readCount(current, buffer)) throw new Error('GetProcessHandleCount failed')
        return buffer.readUInt32LE()
      }
      // Load libraries before counting. Allow a few unrelated handles in the Vitest worker.
      await readMemoryPressure()
      const before = count()
      for (let n = 0; n < 10_000; n++) {
        if ((await readMemoryPressure()).level === 'unknown') throw new Error('Lost native signal')
      }
      const after = count()
      console.info('Windows handle count for 10,000 memory readings', { before, after })
      expect(after - before).toBeLessThanOrEqual(4)
    },
    30_000
  )
})
