import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, posix, sep, win32 } from 'node:path'

import type {
  AgentMaintenanceAction,
  AgentPackageSource
} from '../../../application/dto/AgentMaintenance'
import {
  AgentPackageFailure,
  type AgentPackageLocal,
  type AgentPackages,
  type AgentPackageTarget
} from '../../../application/ports/AgentPackages'
import { providerVersion } from '../../../application/services/AgentProviderVersion'
import {
  agentPathEntries,
  findExecutableOnPath,
  windowsPathExt
} from '../shared/NodeAgentProviderCommandDetector'
import { npmCmdShim, npmPowerShellShim } from '../shared/windowsNpmShims'
import {
  fetchHermesReleaseTag,
  fetchPackageText,
  recipeFor,
  releaseUrl
} from './agentPackageRecipes'
import { runPackageProcess } from './runPackageProcess'

interface Options {
  readonly platform?: NodeJS.Platform
  readonly environment?: NodeJS.ProcessEnv
  readonly home?: string
  readonly fetchText?: typeof fetchPackageText
}

async function smallFile(path: string): Promise<string> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > 128 * 1024) return ''
    const bytes = Buffer.alloc(info.size)
    const { bytesRead } = await file.read(bytes)
    return bytes.toString('utf8', 0, bytesRead)
  } finally {
    await file.close()
  }
}

// Only use metadata belonging to the selected executable. A second installation
// or a stale checkout must not supply the version for the active command.
async function installedVersion(
  id: string,
  home: string,
  executable: string,
  npmRoot: string | null
): Promise<string | null> {
  if (npmRoot) {
    const manifest = JSON.parse(await smallFile(join(npmRoot, 'package.json'))) as {
      name?: unknown
      version?: unknown
    }
    if (manifest.name === recipeFor(id).npm && typeof manifest.version === 'string')
      return providerVersion(manifest.version)
  }
  if (id === 'hermes') {
    const root = join(home, '.hermes', 'hermes-agent')
    const entry = join(root, 'venv', 'bin', 'hermes')
    const wrapper = await smallFile(executable)
    if (!wrapper.split('\n').some((line) => line.trim() === 'exec "' + entry + '" "$@"'))
      return null
    const source = await smallFile(join(root, 'hermes_cli', '__init__.py'))
    return providerVersion(source.match(/^__version__\s*=\s*["']([^"'\r\n]+)["']/m)?.[1] ?? null)
  }
  return null
}

// Windows npm places launchers beside node_modules, outside the package itself.
// A nearby manifest alone is not evidence that a launcher belongs to npm.
async function windowsNpmRoot(file: string, packageName: string): Promise<string | null> {
  if (!/\.cmd$/i.test(file)) return null
  const prefix = await realpath(dirname(file))
  if ((await realpath(file)) !== join(prefix, basename(file))) return null
  const root = join(prefix, 'node_modules', packageName)
  const manifest = JSON.parse(await smallFile(join(root, 'package.json')))
  if (manifest.name !== packageName) return null
  const command = basename(file).slice(0, -4)
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[command]
  if (typeof bin !== 'string') return null
  const entry = bin.replace(/^\.\//, '')
  if (!entry.split('/').every((part) => /^[\w-][\w.-]*$/.test(part))) return null
  const target = join(root, entry)
  if ((await realpath(target)) !== target || !(await stat(target)).isFile()) return null

  const relative = win32.join('node_modules', packageName, entry)
  const expected = npmCmdShim.replace('{entry}', relative)
  const script = (await smallFile(file)).replaceAll('\r\n', '\n')
  // Newer cmd-shim versions set PATHEXT inside the fallback branch.
  const current = expected
    .replace('set PATHEXT=%PATHEXT:;.JS;=;% & ', '')
    .replace('  SET "_prog=node"\n', '  SET "_prog=node"\n  SET PATHEXT=%PATHEXT:;.JS;=;%\n')
  if (script !== expected && script !== current) return null
  const companion = await smallFile(file.replace(/\.cmd$/i, '.ps1')).catch((error) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (
    companion !== null &&
    companion.replaceAll('\r\n', '\n') !==
      npmPowerShellShim.replaceAll('{entry}', relative.replaceAll('\\', '/'))
  )
    return null
  return root
}

async function requireManagedLocation(file: string, root: string, packageName = '') {
  if (isAbsolute(root)) {
    const directory = await realpath(root).catch(() => null)
    if (directory && (await realpath(file)).startsWith(join(directory, packageName) + sep)) return
  }
  throw new AgentPackageFailure('runtime')
}

export class NodeAgentPackages implements AgentPackages {
  private readonly platform: NodeJS.Platform
  private readonly supportedShell: boolean
  private readonly home: string
  private readonly fetchText: typeof fetchPackageText
  constructor(private readonly options: Options = {}) {
    this.platform = options.platform ?? process.platform
    this.supportedShell =
      (this.platform === 'darwin' || this.platform === 'linux') &&
      (process.arch === 'arm64' || process.arch === 'x64')
    this.home = options.home ?? homedir()
    this.fetchText = options.fetchText ?? fetchPackageText
  }

  // Read the hydrated login PATH after the availability probe, never a project directory.
  private environment() {
    const env = { ...(this.options.environment ?? process.env) }
    const paths = agentPathEntries(env, this.platform).filter(isAbsolute)
    if (this.platform === 'win32') {
      // PowerShell needs the same executable extensions used during discovery
      // to wait for .cmd launchers and collect their exit code and output.
      const extensions = windowsPathExt(env)
      for (const key of Object.keys(env)) {
        if (key.toUpperCase() === 'PATH' || key.toUpperCase() === 'PATHEXT') delete env[key]
      }
      env.PATHEXT = extensions
    }
    return {
      ...env,
      PATH: paths.join(this.platform === 'win32' ? win32.delimiter : posix.delimiter),
      CI: '1',
      GIT_TERMINAL_PROMPT: '0'
    }
  }

  private find(name: string) {
    return findExecutableOnPath(name, this.environment(), this.platform)
  }

  private run(
    file: string,
    args: readonly string[],
    signal: AbortSignal,
    mutation = false,
    input?: string
  ) {
    return runPackageProcess(file, args, {
      cwd: this.home,
      environment: this.environment(),
      signal,
      timeout: mutation ? 600_000 : 6000,
      input
    })
  }

  async local(
    { id, executable }: AgentPackageTarget,
    installed: boolean,
    knownVersion: string | null,
    signal: AbortSignal
  ): Promise<AgentPackageLocal> {
    const recipe = recipeFor(id)
    const file = await this.find(executable)
    const manual: AgentPackageLocal = { source: 'manual', version: knownVersion }
    if (!installed) {
      if (file) return manual
      if (recipe.installer && this.supportedShell) return { source: 'native', version: null }
      const manager = id === 'omp' ? 'bun' : 'npm'
      return recipe.npm && (await this.find(manager)) ? { source: manager, version: null } : manual
    }
    if (!file) return manual
    const resolved = await realpath(file)
    const marker = recipe.npm && join(sep, 'lib', 'node_modules', recipe.npm) + sep
    const npmRoot =
      recipe.npm && this.platform === 'win32'
        ? await windowsNpmRoot(file, recipe.npm).catch(() => null)
        : marker && resolved.includes(marker)
          ? resolved.slice(0, resolved.lastIndexOf(marker) + marker.length)
          : null
    const nativeName = this.platform === 'win32' ? executable + '.exe' : executable
    let source: AgentPackageSource = 'manual'
    if (
      id === 'opencode' &&
      resolved.includes(join(sep, 'Cellar', 'opencode') + sep) &&
      (await this.find('brew'))
    )
      source = 'brew'
    else if (
      id === 'omp' &&
      resolved.startsWith(join(this.home, '.bun', 'install', 'global') + sep) &&
      (await this.find('bun'))
    )
      source = 'bun'
    else if (recipe.npm && id !== 'omp' && npmRoot && (await this.find('npm'))) source = 'npm'
    else if (
      recipe.update &&
      dirname(file) === join(this.home, recipe.nativeBin ?? '.local/bin') &&
      (join(await realpath(dirname(file)), nativeName) === resolved ||
        (id === 'codex' &&
          resolved.startsWith(join(this.home, '.codex/packages/standalone') + sep)) ||
        (id === 'claude-code' &&
          resolved.startsWith(join(this.home, '.local/share/claude/versions') + sep)))
    )
      source = 'native'
    if (source === 'manual') return manual
    const version =
      knownVersion ??
      (await installedVersion(id, this.home, file, npmRoot).catch(() => null)) ??
      providerVersion(await this.run(file, ['--version'], signal).catch(() => null))
    return { source, version, location: file }
  }

  async latest(
    id: string,
    source: AgentPackageSource,
    signal: AbortSignal
  ): Promise<string | null> {
    if (id === 'hermes') return providerVersion(await fetchHermesReleaseTag(signal))
    const text = await this.fetchText(releaseUrl(id, source), signal, 6000)
    const metadata = JSON.parse(text) as {
      versions?: { stable?: unknown }
      version?: unknown
    }
    const value = source === 'brew' ? metadata.versions?.stable : metadata.version
    return typeof value === 'string' ? providerVersion(value) : null
  }

  async apply(
    id: string,
    { source, location }: AgentPackageLocal,
    action: AgentMaintenanceAction,
    signal: AbortSignal
  ): Promise<void> {
    const recipe = recipeFor(id)
    const unavailable = new AgentPackageFailure('runtime')
    if (action === 'update' && !location) throw unavailable
    if (source === 'native') {
      if (action === 'update' && location && recipe.update) {
        await this.run(location, recipe.update, signal, true)
        return
      }
      if (action !== 'install' || !recipe.installer || !this.supportedShell) throw unavailable
      const script = await this.fetchText(recipe.installer, signal, 30_000)
      if (!/^#!\s*\/(?:usr\/bin\/env |bin\/)(?:ba)?sh\b/.test(script) || script.includes('\0'))
        throw new AgentPackageFailure('network')
      const args = id === 'hermes' ? ['-s', '--', '--non-interactive'] : ['-s']
      await this.run(id === 'omp' ? '/bin/sh' : '/bin/bash', args, signal, true, script)
      return
    }
    if (source !== 'brew' && source !== 'npm' && source !== 'bun') throw unavailable
    const manager = await this.find(source)
    if (!manager) throw unavailable
    if (source === 'brew' && id === 'opencode' && location) {
      const root = await this.run(manager, ['--cellar', 'opencode'], signal)
      await requireManagedLocation(location, root)
      await this.run(manager, ['upgrade', '--formula', 'opencode'], signal, true)
      return
    }
    if (!recipe.npm) throw unavailable
    const pkg = recipe.npm + '@latest'
    if (source === 'bun' && id === 'omp') {
      await this.run(manager, ['add', '--global', pkg], signal, true)
      return
    }
    if (source !== 'npm' || id === 'omp') throw unavailable
    if (location) {
      const root = await this.run(manager, ['root', '--global'], signal)
      if (this.platform === 'win32') {
        const installed = await windowsNpmRoot(location, recipe.npm).catch(() => null)
        const modules = isAbsolute(root) ? await realpath(root).catch(() => null) : null
        if (!modules || installed !== join(modules, recipe.npm)) throw unavailable
      } else await requireManagedLocation(location, root, recipe.npm)
    }
    await this.run(
      manager,
      ['install', '--global', '--no-fund', '--no-audit', '--engine-strict', pkg],
      signal,
      true
    )
  }
}
