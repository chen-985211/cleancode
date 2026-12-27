import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import { promisify } from 'node:util'
import type { BrowserMenu, BrowserOption } from '../ipc/desktopPreferences'

const run = promisify(execFile)

// Keep automatic suggestions short. Other installations are available via the native picker.
const macApps = ['Safari.app', 'Google Chrome.app', 'Microsoft Edge.app', 'Firefox.app']
const windowsApps = [
  'Google/Chrome/Application/chrome.exe',
  'Microsoft/Edge/Application/msedge.exe',
  'Mozilla Firefox/firefox.exe'
]
const linuxApps = [
  'google-chrome',
  'google-chrome-stable',
  'microsoft-edge',
  'microsoft-edge-stable',
  'firefox',
  'firefox-esr'
]

export function browserName(path: string) {
  const file = win32.basename(path).replace(/\.(desktop|app|exe)$/iu, '')
  switch (file.toLowerCase()) {
    case 'google-chrome':
    case 'google-chrome-stable':
    case 'chrome':
      return /[/\\]Chromium[/\\]Application[/\\]chrome\.exe$/iu.test(path)
        ? 'Chromium'
        : 'Google Chrome'
    case 'msedge':
    case 'microsoft-edge':
    case 'microsoft-edge-stable':
      return 'Microsoft Edge'
    case 'firefox':
    case 'firefox-esr':
      return 'Firefox'
    default:
      return file
  }
}

const legacyNames = new Map([
  ['chrome', 'Google Chrome'],
  ['firefox', 'Firefox'],
  ['safari', 'Safari']
])

interface BrowserEnvironment {
  platform?: NodeJS.Platform
  environment?: NodeJS.ProcessEnv
  home?: string
  defaultBrowser?: () => Promise<BrowserMenu['system']>
}

// Inspect the bundle, never launch the app to find out what it can handle.
async function macExecutable(path: string): Promise<string | null> {
  const contents = posix.join(path, 'Contents')
  const info = posix.join(contents, 'Info.plist')
  if (!(await stat(info)).isFile()) return null
  const { stdout } = await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', info], {
    timeout: 2000
  })
  const metadata = JSON.parse(stdout)
  const executable = metadata.CFBundleExecutable
  if (typeof executable !== 'string' || posix.basename(executable) !== executable) return null
  const types = metadata.CFBundleURLTypes
  if (
    !Array.isArray(types) ||
    !types.some(
      (type) =>
        Array.isArray(type?.CFBundleURLSchemes) &&
        type.CFBundleURLSchemes.some((scheme: unknown) => scheme === 'https' || scheme === 'http')
    )
  )
    return null
  return posix.join(contents, 'MacOS', executable)
}

export class SystemBrowsers {
  private readonly platform: NodeJS.Platform
  constructor(private readonly options: BrowserEnvironment = {}) {
    this.platform = options.platform ?? process.platform
  }

  isPath(path: string) {
    if (!path || Array.from(path).some((c) => c < ' ' || c.charCodeAt(0) === 127)) return false
    if (this.platform === 'win32') return /^[a-z]:[\\/][^:<>"|?*]+\.exe$/iu.test(path)
    return (
      posix.isAbsolute(path) &&
      (this.platform === 'darwin' ? /\.app$/iu.test(path) : !path.endsWith('.desktop'))
    )
  }

  async check(path: string): Promise<BrowserOption | null> {
    if (!this.isPath(path)) return null
    try {
      const executable = this.platform === 'darwin' ? await macExecutable(path) : path
      if (!executable) return null
      const file = await stat(executable)
      if (!file.isFile() || !file.size) return null
      if (this.platform !== 'win32') await access(executable, constants.X_OK)
      return { path, name: browserName(path) }
    } catch {
      return null
    }
  }

  private candidates() {
    const env = this.options.environment ?? process.env
    const home = this.options.home ?? homedir()
    const windows = this.platform === 'win32'
    const paths = windows ? win32 : posix
    const roots = windows
      ? [env.ProgramW6432, env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]
      : this.platform === 'darwin'
        ? ['/Applications', posix.join(home, 'Applications'), '/System/Applications']
        : [
            ...(env.PATH ?? '').split(':'),
            '/usr/bin',
            '/usr/local/bin',
            '/snap/bin',
            posix.join(home, '.local/bin')
          ]
    const files = windows ? windowsApps : this.platform === 'darwin' ? macApps : linuxApps
    const result = new Map<string, string>()
    for (const file of files) {
      for (const root of roots) {
        if (!root || !paths.isAbsolute(root)) continue
        const path = paths.join(root, file)
        const key = windows ? path.toLowerCase() : path
        if (!result.has(key)) result.set(key, path)
      }
    }
    return [...result.values()]
  }

  // A pinned path is never replaced by a different installation with the same name.
  async resolve(choice: string): Promise<BrowserOption | null> {
    if (choice === 'system') return null
    const name = legacyNames.get(choice)
    if (!name) return this.check(choice)
    const candidates = this.candidates().filter((path) => browserName(path) === name)
    const matches = await Promise.all(candidates.map((path) => this.check(path)))
    return matches.find((item) => item !== null) ?? null
  }

  async list(choice: string): Promise<BrowserMenu> {
    const paths = this.candidates()
    if (this.isPath(choice) && !paths.includes(choice)) paths.push(choice)
    const [system, detected] = await Promise.all([
      this.options.defaultBrowser?.().catch(() => null) ?? null,
      Promise.all(paths.map((path) => this.check(path)))
    ])
    // Multiple roots and PATH aliases can point to the same browser. Prefer the explicit selection.
    const byName = new Map<string, BrowserOption>()
    for (const item of detected) {
      if (item && (!byName.has(item.name) || item.path === choice)) byName.set(item.name, item)
    }
    const options = [...byName.values()]
    const selected = options.find(
      (item) => item.path === choice || item.name === legacyNames.get(choice)
    )
    return {
      system,
      options,
      selected: selected?.path ?? choice,
      unavailable: choice !== 'system' && !selected
    }
  }
}
