import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, posix, win32 } from 'node:path'

import type {
  AgentProviderAvailability,
  AgentProviderDetector
} from '../../../application/ports/AgentProviderContribution'

export type FindAgentProviderExecutable = (executable: string) => Promise<string | null>

interface NodeAgentProviderCommandDetectorOptions {
  readonly executable: string
  readonly executableAliases?: readonly string[]
  readonly findExecutable?: FindAgentProviderExecutable
  readonly installCommand?: string
  readonly providerId: string
  readonly requiredExecutables?: readonly string[]
}

export class NodeAgentProviderCommandDetector implements AgentProviderDetector {
  private readonly findExecutable: FindAgentProviderExecutable

  constructor(private readonly options: NodeAgentProviderCommandDetectorOptions) {
    this.findExecutable = options.findExecutable ?? findExecutableOnPath
  }

  async inspect(): Promise<AgentProviderAvailability> {
    try {
      const executablePath = await this.findFirstExecutable([
        this.options.executable,
        ...(this.options.executableAliases ?? [])
      ])
      const requiredExecutables = await Promise.all(
        (this.options.requiredExecutables ?? []).map((executable) =>
          this.findExecutable(executable)
        )
      )
      if (executablePath && requiredExecutables.every(Boolean)) {
        return {
          providerId: this.options.providerId,
          status: 'installed',
          version: 'available'
        }
      }
      return {
        ...(this.options.installCommand
          ? { installCommand: this.options.installCommand }
          : undefined),
        providerId: this.options.providerId,
        reason: 'not_found',
        status: 'missing',
        version: null
      }
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
      return {
        providerId: this.options.providerId,
        reason: code === 'EACCES' || code === 'EPERM' ? 'permission_denied' : 'command_failed',
        status: 'temporarily_unavailable',
        version: null
      }
    }
  }

  private async findFirstExecutable(executables: readonly string[]): Promise<string | null> {
    for (const executable of executables) {
      const found = await this.findExecutable(executable)
      if (found) return found
    }
    return null
  }
}

function windowsVariable(environment: NodeJS.ProcessEnv, name: string) {
  if (environment[name] !== undefined) return environment[name]
  const key = Object.keys(environment).find((key) => key.toUpperCase() === name)
  return key ? environment[key] : undefined
}

export function windowsPathExt(environment: NodeJS.ProcessEnv) {
  return windowsVariable(environment, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD'
}

export function agentPathEntries(environment: NodeJS.ProcessEnv, platform: NodeJS.Platform) {
  if (platform !== 'win32') return (environment.PATH ?? '').split(posix.delimiter).filter(Boolean)
  return (windowsVariable(environment, 'PATH') ?? '')
    .split(win32.delimiter)
    .map((directory) => directory.trim().replace(/^"|"$/g, ''))
    .filter(Boolean)
}

export async function findExecutableOnPath(
  executable: string,
  environment: NodeJS.ProcessEnv = process.env,
  runtimePlatform: NodeJS.Platform = process.platform
): Promise<string | null> {
  const directories = isAbsolute(executable) ? [''] : agentPathEntries(environment, runtimePlatform)
  const names = executableCandidates(executable, environment, runtimePlatform)
  const candidates = directories.flatMap((directory) => names.map((name) => join(directory, name)))
  for (const candidate of candidates) {
    try {
      if (!(await stat(candidate)).isFile()) continue
      if (runtimePlatform !== 'win32') await access(candidate, constants.X_OK)
      return candidate
    } catch {
      // Continue scanning the hydrated PATH.
    }
  }
  return null
}

function executableCandidates(
  candidate: string,
  environment: NodeJS.ProcessEnv,
  runtimePlatform: NodeJS.Platform
): readonly string[] {
  if (runtimePlatform !== 'win32' || extname(candidate)) return [candidate]
  // npm also writes an extensionless POSIX script alongside the Windows launcher.
  return windowsPathExt(environment)
    .split(win32.delimiter)
    .map((extension) => extension.trim().toLowerCase())
    .filter((extension) => /^\.[a-z0-9]+$/.test(extension))
    .map((extension) => candidate + extension)
}
