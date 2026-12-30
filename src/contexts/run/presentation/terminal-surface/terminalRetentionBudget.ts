import type { TerminalSurface } from './terminalSurfaceTypes'

export interface TerminalMemoryPressure {
  readonly level: 'normal' | 'warning' | 'critical' | 'unknown'
  readonly memoryGiB: number
}

export interface TerminalForegroundCost {
  readonly bytes: number
  readonly count: number
  readonly graphicsCount: number
}

const MiB = 1024 ** 2
const severity = { normal: 0, unknown: 1, warning: 2, critical: 3 }
const staleSignalMs = 20_000
const recoverySamples = 3
const slowOutputMs = 750

/** A relative cost, not a heap measurement. Use cached geometry only; reading
 * layout here forces a synchronous reflow for each project handoff. */
export function terminalViewCost(surface: TerminalSurface, promoting = false) {
  const {
    scrollbackCells = 0,
    pendingOutputBytes,
    rendererState,
    awaitingAcceleration
  } = surface.getDiagnostics()
  const target = surface.rasterTarget
  const pixels = target?.getRasterCost(target.getRasterScale()) ?? 0
  // Allow for the mounted host, glyphs, two RGBA buffers and xterm cell storage.
  const resident = 6 * MiB + scrollbackCells * 16 + pendingOutputBytes * 2
  const webgl = rendererState === 'webgl'
  const graphics = webgl || awaitingAcceleration || promoting ? 6 * MiB + pixels * 8 : 0
  return { resident, graphics, full: resident + graphics, webgl }
}

function windowBudget({ level, memoryGiB }: TerminalMemoryPressure): number {
  if (level === 'warning') return Math.min(256, memoryGiB * 16) * MiB
  // Small, healthy machines can otherwise lose an entire rotation despite
  // having room for the text buffers. Never take more than 1/16 of RAM.
  const workingSet = Math.max(128, memoryGiB * 32)
  return Math.min(512, memoryGiB * 64, workingSet) * MiB
}

interface Candidate {
  readonly key: string
  readonly surface: TerminalSurface
  readonly detached: boolean
  readonly aged: boolean
}

export class TerminalRetentionBudget {
  private pressure?: TerminalMemoryPressure
  private staleTimer?: ReturnType<typeof setTimeout>
  private recovering = 0
  private missing = true
  private slowSamples = 0
  private outputCooldown = 0

  constructor(private readonly onChange: () => void) {}

  update(pressure: TerminalMemoryPressure, pendingAgeMs: number): void {
    clearTimeout(this.staleTimer)
    if (pendingAgeMs >= slowOutputMs) {
      if (++this.slowSamples >= 2) this.outputCooldown = recoverySamples
    } else {
      this.slowSamples = 0
      if (this.outputCooldown) this.outputCooldown--
    }
    if (pressure.level === 'unknown') {
      this.loseSignal()
      return
    }
    // Missing samples can restrict the last known budget, never enlarge it.
    // Only consecutive improvements lift an actual system warning.
    const previous = this.pressure
    if (
      !previous ||
      severity[pressure.level] >= severity[previous.level] ||
      ++this.recovering >= recoverySamples
    ) {
      this.pressure = pressure
      this.recovering = 0
      this.missing = false
    }
    this.staleTimer = setTimeout(() => this.loseSignal(), staleSignalMs)
    this.onChange()
  }

  private loseSignal(): void {
    this.missing = true
    this.recovering = 0
    this.slowSamples = 0
    this.onChange()
  }

  get expireInactive(): boolean {
    return this.missing
  }

  get ageGraphics(): boolean {
    return this.pressure?.level === 'warning'
  }

  allocate(active: TerminalForegroundCost, ranked: Candidate[]) {
    const level = this.pressure?.level
    const victims: string[] = []
    const releaseGraphics: Candidate[] = []
    const graphics: { entry: Candidate; bytes: number }[] = []
    if (level === 'critical') return { victims: ranked.map((entry) => entry.key), releaseGraphics }
    // Cold starts need a slot up front. A returning DOM grid can paint without
    // one and reserves its slot only when it is about to install the addon.
    let slots = Math.max(0, 14 - active.graphicsCount)
    const constrained = this.missing || this.outputCooldown > 0
    let count = Math.min(constrained ? 6 : 32, 32 - active.count)
    let bytes = this.pressure ? windowBudget(this.pressure) - active.bytes : 160 * MiB
    if (constrained) bytes = Math.min(bytes, 160 * MiB)

    // Keep the live stream and its existing xterm before spending spare bytes on
    // accelerated drawing. Detached projections are least valuable and go last.
    for (const entry of ranked) {
      if (entry.detached) continue
      const cost = terminalViewCost(entry.surface)
      const flexible = !!entry.surface.releaseBackgroundGraphics
      const required = flexible ? cost.resident : cost.full
      if (count <= 0 || required > bytes || (!flexible && cost.webgl && slots <= 0)) {
        victims.push(entry.key)
        continue
      }
      count--
      bytes -= required
      if (!cost.webgl) continue
      if (flexible) graphics.push({ entry, bytes: cost.graphics })
      else slots--
    }
    for (const item of graphics) {
      if (slots > 0 && item.bytes <= bytes && !(item.entry.aged && this.ageGraphics)) {
        slots--
        bytes -= item.bytes
      } else releaseGraphics.push(item.entry)
    }
    let detached = 0
    for (const entry of ranked) {
      if (!entry.detached) continue
      const cost = terminalViewCost(entry.surface)
      if (count > 0 && detached < 6 && cost.full <= bytes && (!cost.webgl || slots > 0)) {
        count--
        detached++
        bytes -= cost.full
        if (cost.webgl) slots--
      } else victims.push(entry.key)
    }
    return { victims, releaseGraphics }
  }

  dispose(): void {
    clearTimeout(this.staleTimer)
  }
}
