// One key per independently stored value. Retrying a write must not repeat a UI action.
export type LocalPreference =
  | 'language'
  | 'theme'
  | 'interface'
  | 'projectSidebar'
  | 'todo'
  | 'notifications'
  | 'shortcuts'
  | 'nodeFocus'
  | 'blankZoom'
  | 'follow'
  | 'visualNoise'
  | 'terminalDisplay'
  | 'terminalInput'
  | 'scrollback'
  | 'workflow'

const pending = new Map<LocalPreference, () => void>()
const listeners = new Set<() => void>()
let failed: readonly LocalPreference[] = []

export function saveLocalPreference(key: LocalPreference, write: () => void) {
  try {
    write()
    if (!pending.delete(key)) return
  } catch {
    pending.set(key, write)
  }
  failed = [...pending.keys()]
  for (const listener of listeners) listener()
}

export const localPreferenceFailures = {
  snapshot: () => failed,
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  retry(keys: readonly LocalPreference[]) {
    for (const key of keys) {
      const write = pending.get(key)
      if (write) saveLocalPreference(key, write)
    }
  }
}
