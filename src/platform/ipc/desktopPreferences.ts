import type { TerminalShellMenu } from '../../contexts/run/application/services/TerminalShellPreferences'

const desktopChoices = {
  retention: ['keep', '7', '14', '30'],
  shell: ['auto', 'bash', 'zsh', 'fish', 'sh', 'pwsh.exe', 'powershell.exe', 'cmd.exe'],
  background: [false, true],
  minimizeToTray: [false, true],
  awake: [false, true],
  browser: ['system', 'chrome', 'firefox', 'safari']
} as const
type DesktopChoices = {
  [K in keyof typeof desktopChoices]: (typeof desktopChoices)[K][number]
}
export type DesktopPreferences = Omit<DesktopChoices, 'shell' | 'browser'> & {
  shell: string
  browser: string
}
export type LoginItemState =
  'enabled' | 'disabled' | 'requires-approval' | 'blocked' | 'development' | 'unavailable'
export type DesktopPreferenceSnapshot = DesktopPreferences & { loginItem: LoginItemState }
export type DesktopPreferencePatch = Partial<DesktopChoices> | { openAtLogin: boolean }
export const desktopDefaults: DesktopPreferences = {
  retention: 'keep',
  shell: 'auto',
  background: false,
  minimizeToTray: false,
  awake: false,
  browser: 'system'
}
export function isLoginItemPatch(value: unknown): value is { openAtLogin: boolean } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value)
  return (
    entries.length === 1 && entries[0][0] === 'openAtLogin' && typeof entries[0][1] === 'boolean'
  )
}
export function isPreferencePatch(value: unknown): value is Partial<DesktopChoices> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value)
  return (
    entries.length > 0 &&
    entries.every(
      ([key, item]) =>
        Object.hasOwn(desktopChoices, key) &&
        (desktopChoices[key as keyof DesktopPreferences] as readonly unknown[]).includes(item)
    )
  )
}
export interface BrowserOption {
  readonly name: string
  readonly path: string
}
export interface BrowserMenu {
  readonly system: { readonly name: string } | null
  readonly options: readonly BrowserOption[]
  readonly selected: string
  readonly unavailable: boolean
}
export interface DesktopPreferencesApi {
  listBrowsers(): Promise<BrowserMenu>
  selectBrowser(path: string | null): Promise<'saved' | 'cancelled' | 'invalid'>
  onBrowserFallback(listener: () => void): () => void
  listShells(): Promise<TerminalShellMenu>
  selectShell(path: string | null): Promise<'saved' | 'cancelled' | 'invalid'>
  onShellFallback(listener: () => void): () => void
  alert(input: { title: string; system: boolean; sound: boolean; front: boolean }): Promise<void>
  read(): Promise<DesktopPreferenceSnapshot>
  update(change: DesktopPreferencePatch): Promise<DesktopPreferenceSnapshot>
}

export interface WorkspaceUsage {
  readonly name: string
  readonly bytes: number
  readonly partial: boolean
}
export interface StorageApi {
  info(): Promise<{ directory: string; cache: number }>
  usage(): Promise<readonly WorkspaceUsage[]>
  clear(): Promise<number>
}
