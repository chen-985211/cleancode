export const memoryPressureChannel = 'cleancode:memory-pressure'

/** Coarse resource information only. No native handles, paths or per-process metrics. */
export interface MemoryPressure {
  readonly level: 'normal' | 'warning' | 'critical' | 'unknown'
  readonly memoryGiB: number
}

export function decodeMemoryPressure(value: unknown): MemoryPressure | undefined {
  if (!value || typeof value !== 'object') return
  const { level, memoryGiB } = value as Partial<MemoryPressure>
  if (level !== 'normal' && level !== 'warning' && level !== 'critical' && level !== 'unknown')
    return
  if (
    typeof memoryGiB !== 'number' ||
    !Number.isSafeInteger(memoryGiB) ||
    memoryGiB < (level === 'unknown' ? 0 : 1)
  )
    return
  return { level, memoryGiB }
}
