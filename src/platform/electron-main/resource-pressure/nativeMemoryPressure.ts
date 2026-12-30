import { totalmem } from 'node:os'
import type { MemoryPressure } from '../../ipc/memoryPressure'
import { headroomPressure, pressureSample, unknownPressure, worstPressure } from './memoryHeadroom'

// kern.memorystatus_vm_pressure_level reports dispatch pressure flags. Free pages
// alone are not a useful indication of pressure on a system with compressed memory.
export function darwinMemoryPressure(flag: number, bytes: number): MemoryPressure {
  const level = flag === 1 ? 'normal' : flag === 2 ? 'warning' : flag === 4 ? 'critical' : 'unknown'
  return pressureSample(level, bytes)
}

interface WindowsMemoryApi {
  createNotification(type: number): unknown
  queryNotification(handle: unknown, state: Buffer): number
  closeHandle(handle: unknown): void
  memoryStatus(status: Buffer): number
}

function notificationState(api: WindowsMemoryApi, type: 0 | 1): boolean | undefined {
  const state = Buffer.alloc(4)
  let handle: unknown
  try {
    handle = api.createNotification(type)
    if (!handle) return
    if (api.queryNotification(handle, state)) return state.readUInt32LE() !== 0
  } catch {
    // A partial reading can still warn about low physical or commit headroom.
  } finally {
    if (handle) api.closeHandle(handle)
  }
}

export function readWindowsMemoryPressure(api: WindowsMemoryApi): MemoryPressure {
  const low = notificationState(api, 0)
  if (low) return pressureSample('critical', totalmem())
  const high = notificationState(api, 1)
  const notification =
    low === undefined || high === undefined ? 'unknown' : high ? 'normal' : 'warning'

  // MEMORYSTATUSEX has two DWORDs followed by seven DWORDLONGs. Available
  // page file is the commit headroom available to this process, not disk space.
  const status = Buffer.alloc(64)
  status.writeUInt32LE(status.length)
  try {
    if (!api.memoryStatus(status))
      return pressureSample(worstPressure(notification, 'unknown'), totalmem())
  } catch {
    return pressureSample(worstPressure(notification, 'unknown'), totalmem())
  }
  const bytes = (offset: number) => Number(status.readBigUInt64LE(offset))
  return pressureSample(
    worstPressure(
      notification,
      headroomPressure(bytes(8), bytes(16)),
      headroomPressure(bytes(24), bytes(32))
    ),
    bytes(8)
  )
}

export async function createNativeMemoryReader(): Promise<() => MemoryPressure> {
  const { default: koffi } = await import('koffi')
  if (process.platform === 'darwin') {
    const sysctl = koffi
      .load(null)
      .func('int sysctlbyname(const char *, void *, size_t *, void *, size_t)')
    return () => {
      const flag = Buffer.alloc(4)
      const size = Buffer.alloc(8)
      size.writeBigUInt64LE(BigInt(flag.length))
      const rc = sysctl('kern.memorystatus_vm_pressure_level', flag, size, null, 0)
      return rc === 0 && size.readBigUInt64LE() === 4n
        ? darwinMemoryPressure(flag.readUInt32LE(), totalmem())
        : unknownPressure
    }
  }
  if (process.platform === 'win32') {
    const kernel = koffi.load('kernel32.dll')
    const api: WindowsMemoryApi = {
      createNotification: kernel.func('void * __stdcall CreateMemoryResourceNotification(int)'),
      queryNotification: kernel.func(
        'int __stdcall QueryMemoryResourceNotification(void *, void *)'
      ),
      closeHandle: kernel.func('int __stdcall CloseHandle(void *)'),
      memoryStatus: kernel.func('int __stdcall GlobalMemoryStatusEx(void *)')
    }
    return () => readWindowsMemoryPressure(api)
  }
  return () => unknownPressure
}
