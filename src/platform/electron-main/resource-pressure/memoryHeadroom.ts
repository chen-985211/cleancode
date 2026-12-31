import type { MemoryPressure } from '../../ipc/memoryPressure'

const MiB = 1024 ** 2
export const GiB = 1024 * MiB
export const unknownPressure: MemoryPressure = { level: 'unknown', memoryGiB: 0 }
type Level = MemoryPressure['level']

export function pressureSample(level: Level, bytes: number): MemoryPressure {
  if (!Number.isFinite(bytes) || bytes <= 0) return unknownPressure
  return { level, memoryGiB: Math.max(1, Math.floor(bytes / GiB)) }
}

export function worstPressure(...levels: Level[]): Level {
  if (levels.includes('critical')) return 'critical'
  if (levels.includes('warning')) return 'warning'
  if (levels.includes('unknown')) return 'unknown'
  return 'normal'
}

// Bound absolute thresholds so a large host with several GiB spare isn't treated
// like a small container. Native low-memory notifications always take precedence.
export function headroomPressure(total: number, available: number): Level {
  if (!Number.isFinite(total) || !Number.isFinite(available) || total <= 0 || available > total)
    return 'unknown'
  if (available <= Math.min(total * 0.03, 384 * MiB)) return 'critical'
  if (available <= Math.min(total * 0.12, 1536 * MiB)) return 'warning'
  return 'normal'
}
