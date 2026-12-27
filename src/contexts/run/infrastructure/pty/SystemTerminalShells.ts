import { constants } from 'node:fs'
import { access, readFile, stat } from 'node:fs/promises'
import { posix, win32 } from 'node:path'
import type {
  TerminalShellDiscoveryPort,
  TerminalShellOption
} from '../../application/ports/TerminalShellDiscoveryPort'
import {
  createPowerShell7Candidates,
  isWindowsAppExecutionAlias,
  resolveInboxWindowsPowerShellExecutable,
  resolveTerminalShellExecutable,
  tryResolveAppExecutionAliasByReadlink
} from './TerminalShellExecutableResolver'

const unixShells = [
  'zsh',
  'bash',
  'fish',
  'sh',
  'dash',
  'ksh',
  'csh',
  'tcsh',
  'nu',
  'pwsh',
  'xonsh',
  'elvish'
]
const windowsShells = ['pwsh.exe', 'powershell.exe', 'cmd.exe', 'bash.exe', 'nu.exe', 'fish.exe']

export class SystemTerminalShells implements TerminalShellDiscoveryPort {
  private readonly environment: NodeJS.ProcessEnv
  private readonly platform: NodeJS.Platform
  readonly providerResolvesDefault: boolean
  private readonly shellsFile: string
  constructor(
    options: {
      environment?: NodeJS.ProcessEnv
      shellsFile?: string
      platform?: NodeJS.Platform
    } = {}
  ) {
    this.environment = options.environment ?? process.env
    this.platform = options.platform ?? process.platform
    this.providerResolvesDefault = this.platform === 'win32'
    this.shellsFile = options.shellsFile ?? '/etc/shells'
  }

  isPath(value: string) {
    if (Array.from(value).some((char) => char < ' ' || char.charCodeAt(0) === 127)) return false
    return this.providerResolvesDefault
      ? /^[a-z]:[\\/][^:<>"|?*]+\.exe$/iu.test(value) && !isWindowsAppExecutionAlias(value)
      : posix.isAbsolute(value)
  }

  async check(path: string): Promise<TerminalShellOption | null> {
    if (!this.isPath(path)) return null
    const name = (this.providerResolvesDefault ? win32 : posix).basename(path)
    if (name === 'nologin' || name === 'false') return null
    try {
      const metadata = await stat(path)
      if (!metadata.isFile() || !metadata.size) return null
      if (!this.providerResolvesDefault) await access(path, constants.X_OK)
      return { name, path }
    } catch {
      return null
    }
  }

  async system(): Promise<TerminalShellOption | null> {
    const windows = this.providerResolvesDefault
    const path = await resolveTerminalShellExecutable({
      environment: this.environment,
      platform: this.platform,
      // Discovery must never execute a candidate to probe a Windows Store alias.
      resolveAppExecutionAlias: tryResolveAppExecutionAliasByReadlink
    })
    return (
      (await this.check(path)) ??
      this.check(windows ? resolveInboxWindowsPowerShellExecutable(this.environment) : '/bin/sh')
    )
  }

  async installed(): Promise<TerminalShellOption[]> {
    const windows = this.providerResolvesDefault
    const paths = windows ? win32 : posix
    const env = this.environment
    const candidates = new Map<string, string>()
    const add = (path: string) => {
      if (!this.isPath(path)) return
      const key = windows ? win32.normalize(path).toLowerCase() : path
      if (!candidates.has(key)) candidates.set(key, path)
    }
    if (windows) {
      createPowerShell7Candidates(env).forEach(add)
      const inbox = resolveInboxWindowsPowerShellExecutable(env)
      add(inbox)
      add(win32.resolve(win32.dirname(inbox), '../../cmd.exe'))
    }
    const pathValue = windows ? (env.Path ?? env.PATH) : env.PATH
    const directories = (pathValue ?? '').split(paths.delimiter)
    if (!windows) directories.push('/bin', '/usr/bin', '/usr/local/bin', '/opt/homebrew/bin')
    for (const raw of directories) {
      const directory = windows ? raw.trim().replace(/^"|"$/gu, '') : raw
      if (!paths.isAbsolute(directory)) continue
      for (const name of windows ? windowsShells : unixShells) add(paths.join(directory, name))
    }
    if (!windows) {
      const entries = await readFile(this.shellsFile, 'utf8').catch(() => '')
      for (const line of entries.split('\n')) add(line.split('#')[0]!.trim())
    }
    const available = await Promise.all(Array.from(candidates.values(), (path) => this.check(path)))
    return available.filter((option): option is TerminalShellOption => option !== null)
  }
}
