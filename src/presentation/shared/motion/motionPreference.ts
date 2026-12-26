export interface MotionPreferenceStore {
  readonly getSnapshot: () => boolean
  readonly subscribe: (listener: () => void) => () => void
}

// CleanCode renders full motion by default. Individual interactions can still
// request an immediate result, for example when restoring an existing surface.
const subscribers = new Set<() => void>()
let level = 'standard'
export function setMotionLevel(next: string) {
  if (level === next) return
  level = next
  subscribers.forEach((fn) => fn())
}
export function motionScale() {
  return level === 'off' ? 0 : level === 'reduced' ? 0.5 : 1
}
export const motionPreferenceStore: MotionPreferenceStore = {
  getSnapshot: () => level === 'off',
  subscribe: (fn) => {
    subscribers.add(fn)
    return () => {
      subscribers.delete(fn)
    }
  }
}

export function prefersReducedMotion(): boolean {
  return motionPreferenceStore.getSnapshot()
}
