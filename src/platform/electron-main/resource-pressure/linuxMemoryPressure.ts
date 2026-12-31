import { posix } from 'node:path'
import type { MemoryPressure } from '../../ipc/memoryPressure'
import { headroomPressure, pressureSample, worstPressure } from './memoryHeadroom'

type Level = MemoryPressure['level']
type ReadText = (path: string) => Promise<string>

function pressureStalls(psi: string): Level {
  // PSI avg10 is % of time stalled in the preceding ten seconds. Full
  // stalls (all runnable tasks blocked) are more costly than partial stalls.
  const some = Number(/^some\s+avg10=([\d.]+)/m.exec(psi)?.[1])
  const full = Number(/^full\s+avg10=([\d.]+)/m.exec(psi)?.[1])
  if (full >= 2 || some >= 10) return 'critical'
  if (full >= 0.2 || some >= 1) return 'warning'
  return 'normal'
}

function groupPaths(membership: string): string[] {
  const mount = '/sys/fs/cgroup'
  const path = /^0::\/(.*)$/m.exec(membership)?.[1]
  if (!path) return [mount]
  const parts = path.split('/')
  if (parts.some((part) => !part || part === '..' || part === '.' || part.includes('\0')))
    return [mount]
  // A namespace may expose a tighter limit at the root. Bound the number
  // of reads even for unusually deep, delegated hierarchies.
  const groups = [mount]
  for (let n = parts.length; n > 0 && groups.length <= 8; n--) {
    groups.push(posix.join(mount, ...parts.slice(0, n)))
  }
  return groups
}

function limit(text: string): number {
  if (!text || text === 'max') return Infinity
  return /^\d+$/.test(text) ? Number(text) : NaN
}

async function readGroup(read: ReadText, root: string) {
  const [max, high, psi] = await Promise.all([
    read(posix.join(root, 'memory.max')),
    read(posix.join(root, 'memory.high')),
    read(posix.join(root, 'memory.pressure'))
  ])
  const total = Math.min(limit(max), limit(high))
  const stalls = pressureStalls(psi)
  if (total === Infinity) return { total, level: stalls }
  if (!Number.isFinite(total)) return { total: Infinity, level: worstPressure(stalls, 'unknown') }
  const current = await read(posix.join(root, 'memory.current'))
  const used = /^\d+$/.test(current) ? Number(current) : NaN
  let available = total - used
  if (total > 0 && available < total * 0.12) {
    // File reads can fill a cgroup with reclaimable cache. Account only
    // for the inactive pages, and keep PSI stalls authoritative.
    const stat = await read(posix.join(root, 'memory.stat'))
    const inactive = Number(/^inactive_file\s+(\d+)$/m.exec(stat)?.[1])
    if (inactive > 0 && inactive <= used) available += inactive
  }
  return {
    total: Math.max(1, total),
    level: worstPressure(stalls, total === 0 ? 'critical' : headroomPressure(total, available))
  }
}

export async function readLinuxMemoryPressure(readText: ReadText): Promise<MemoryPressure> {
  // PSI and cgroup v2 are optional, notably on older kernels and in containers.
  const read = async (path: string) => {
    try {
      return (await readText(path)).trim()
    } catch {
      return ''
    }
  }
  const [meminfo, psi, membership] = await Promise.all([
    read('/proc/meminfo'),
    read('/proc/pressure/memory'),
    read('/proc/self/cgroup')
  ])
  const total = Number(/^MemTotal:\s+(\d+) kB/m.exec(meminfo)?.[1]) * 1024
  const available = Number(/^MemAvailable:\s+(\d+) kB/m.exec(meminfo)?.[1]) * 1024
  const groups = await Promise.all(groupPaths(membership).map((path) => readGroup(read, path)))
  const level = worstPressure(
    headroomPressure(total, available),
    pressureStalls(psi),
    ...groups.map((group) => group.level)
  )
  return pressureSample(level, Math.min(total || Infinity, ...groups.map((group) => group.total)))
}
