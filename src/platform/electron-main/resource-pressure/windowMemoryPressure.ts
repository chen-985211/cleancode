import { memoryPressureChannel, type MemoryPressure } from '../../ipc/memoryPressure'
import { unknownPressure } from './memoryHeadroom'
import { withAppFootprint } from './readMemoryPressure'

interface WindowContents {
  isDestroyed(): boolean
  on(event: 'did-finish-load', listener: () => void): void
  once(event: 'destroyed', listener: () => void): void
  removeListener(event: 'did-finish-load', listener: () => void): void
  send(channel: string, sample: MemoryPressure): void
}

export function bindWindowMemoryPressure(
  contents: WindowContents,
  read: () => Promise<MemoryPressure>,
  workingSetBytes?: () => number
): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let running = false

  async function sample(): Promise<void> {
    if (stopped || running || contents.isDestroyed()) return
    clearTimeout(timer)
    running = true
    let pressure: MemoryPressure
    try {
      pressure = await read()
    } catch {
      pressure = unknownPressure
    } finally {
      running = false
    }
    if (stopped || contents.isDestroyed()) return
    if (workingSetBytes) {
      try {
        pressure = withAppFootprint(pressure, workingSetBytes())
      } catch {
        // A process can exit during metrics collection. Keep the system reading.
      }
    }
    // Heartbeats let a new subscriber start without a renderer-initiated IPC
    // round trip and allow a stale signal to expire, even on a long idle.
    timer = setTimeout(requestSample, 5_000)
    try {
      contents.send(memoryPressureChannel, pressure)
    } catch {
      // The renderer may have been replaced. The next load requests a fresh sample.
    }
  }

  function requestSample(): void {
    void sample()
  }

  contents.on('did-finish-load', requestSample)
  contents.once('destroyed', () => {
    stopped = true
    clearTimeout(timer)
    contents.removeListener('did-finish-load', requestSample)
  })
}
