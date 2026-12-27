import type {
  TerminalShellDiscoveryPort,
  TerminalShellOption
} from '../ports/TerminalShellDiscoveryPort'

export interface TerminalShellMenu {
  readonly system: TerminalShellOption | null
  readonly options: readonly TerminalShellOption[]
  readonly selected: string
  readonly unavailable: boolean
}

export class TerminalShellPreferences {
  constructor(private readonly discovery: TerminalShellDiscoveryPort) {}

  isPath(value: string): boolean {
    return this.discovery.isPath(value)
  }

  async list(choice: string): Promise<TerminalShellMenu> {
    const [system, installed] = await Promise.all([
      this.discovery.system(),
      this.discovery.installed()
    ])
    const selected = await this.resolve(choice, installed)
    const options = [...installed]
    if (system && !options.some((option) => option.path === system.path)) options.unshift(system)
    if (selected && !options.some((option) => option.path === selected.path)) options.push(selected)
    return {
      system,
      options,
      selected: selected?.path ?? choice,
      unavailable: choice !== 'auto' && !selected
    }
  }

  // Only the native picker can introduce a custom path.
  async validateSelection(
    value: string,
    fromPicker: boolean,
    current: string
  ): Promise<string | null> {
    if (!fromPicker && value === 'auto') return value
    if (!this.isPath(value)) return null
    if (!fromPicker && value !== current) {
      const { options } = await this.list('auto')
      if (!options.some((item) => item.path === value)) return null
    }
    return (await this.discovery.check(value))?.path ?? null
  }

  async forLaunch(choice: string): Promise<{ shell: string | undefined; fallback: boolean }> {
    const selected = await this.resolve(choice)
    if (selected) return { shell: selected.path, fallback: false }
    const shell = this.discovery.providerResolvesDefault
      ? undefined
      : (await this.discovery.system())?.path
    return { shell, fallback: choice !== 'auto' }
  }

  private async resolve(choice: string, installed?: readonly TerminalShellOption[]) {
    if (choice === 'auto') return null
    if (this.isPath(choice)) return this.discovery.check(choice)
    // Older preferences store a bare executable name, resolved in discovery order.
    return (
      (installed ?? (await this.discovery.installed())).find((option) => option.name === choice) ??
      null
    )
  }
}
