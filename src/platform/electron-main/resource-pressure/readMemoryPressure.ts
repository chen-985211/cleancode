import { readFile } from 'node:fs/promises'
import type { MemoryPressure } from '../../ipc/memoryPressure'
import { readLinuxMemoryPressure } from './linuxMemoryPressure'
import { GiB, unknownPressure, worstPressure } from './memoryHeadroom'
import { createNativeMemoryReader } from './nativeMemoryPressure'

let native: Promise<() => MemoryPressure> | undefined

export async function readMemoryPressure(): Promise<MemoryPressure> {
  if (process.platform === 'linux') {
    return readLinuxMemoryPressure((path) => readFile(path, 'utf8'))
  }
  native ??= createNativeMemoryReader().catch(() => () => unknownPressure)
  return (await native)()
}

// Working sets can include shared pages. Use this as a coarse, independent
// guard, never as a measurement of the memory owned by a single terminal.
export function withAppFootprint(system: MemoryPressure, bytes: number): MemoryPressure {
  const memory = system.memoryGiB * GiB
  const level =
    bytes >= Math.max(1.5 * GiB, memory / 4)
      ? 'critical'
      : bytes >= Math.max(GiB, memory / 8)
        ? 'warning'
        : 'normal'
  if (level === 'normal') return system
  return { memoryGiB: Math.max(1, system.memoryGiB), level: worstPressure(system.level, level) }
}
