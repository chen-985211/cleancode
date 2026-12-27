import { saveLocalPreference } from '../../../../presentation/shared/localPreferenceWrites'
import type { Terminal } from '@xterm/xterm'
const key = 'cleancode.terminal-input.v1'
const defaults = { copy: false, paste: false, confirm: true }
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
    return {
      copy: saved.copy === true,
      paste: saved.paste === true,
      confirm: saved.confirm !== false
    }
  } catch {
    return defaults
  }
}
let preferences = load()
export function inputPreferences() {
  return preferences
}
export function setInputPreference(patch: Partial<typeof defaults>) {
  preferences = { ...preferences, ...patch }
  saveLocalPreference('terminalInput', () => localStorage.setItem(key, JSON.stringify(preferences)))
  return preferences
}
export function watchSelection(term: Terminal) {
  let timer: number | undefined
  const cancel = () => window.clearTimeout(timer)
  const listener = term.onSelectionChange?.(() => {
    cancel()
    if (!preferences.copy || !term.hasSelection()) return
    timer = window.setTimeout(() => {
      if (preferences.copy && term.hasSelection())
        void navigator.clipboard?.writeText(term.getSelection()).catch(() => undefined)
    }, 120)
  })
  return {
    cancel,
    dispose() {
      cancel()
      listener?.dispose()
    }
  }
}
