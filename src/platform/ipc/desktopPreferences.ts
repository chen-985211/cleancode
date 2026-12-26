const desktopChoices = {
  retention: ['keep', '7', '14', '30'],
  shell: ['auto', 'bash', 'zsh', 'fish', 'sh', 'pwsh.exe', 'powershell.exe', 'cmd.exe'],
  background: [false, true],
  awake: [false, true],
  browser: ['system', 'chrome', 'firefox', 'safari']
} as const
export type DesktopPreferences = {
  [K in keyof typeof desktopChoices]: (typeof desktopChoices)[K][number]
}
export type DesktopPreferencePatch = Partial<DesktopPreferences>
export const desktopDefaults: DesktopPreferences = {
  retention: 'keep',
  shell: 'auto',
  background: false,
  awake: false,
  browser: 'system'
}
export function isPreferencePatch(value: unknown): value is DesktopPreferencePatch {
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
export interface DesktopPreferencesApi {
  alert(input: { title: string; system: boolean; sound: boolean; front: boolean }): Promise<void>
  read(): Promise<DesktopPreferences>
  update(change: DesktopPreferencePatch): Promise<DesktopPreferences>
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
