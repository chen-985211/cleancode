export interface TerminalShellOption {
  readonly name: string
  readonly path: string
}

export interface TerminalShellDiscoveryPort {
  system(): Promise<TerminalShellOption | null>
  installed(): Promise<readonly TerminalShellOption[]>
  isPath(value: string): boolean
  check(path: string): Promise<TerminalShellOption | null>
  /** Leave automatic Windows selection to the Provider's PowerShell fallback chain. */
  readonly providerResolvesDefault?: boolean
}
