import { createContext, useEffect, useState } from 'react'
import type {
  WorkspaceFileChangeListener,
  WorkspaceFileScope,
  WorkspaceFilesApi
} from '../../../application/dto/WorkspaceFiles'

export const WorkspaceFileUpdateListeners = createContext<Set<WorkspaceFileChangeListener> | null>(
  null
)

export function useWorkspaceFileUpdates(api: WorkspaceFilesApi, scope: WorkspaceFileScope) {
  const [listeners] = useState(() => new Set<WorkspaceFileChangeListener>())
  useEffect(() => {
    let active = true
    let stop: (() => void) | undefined
    let fallback: number | undefined
    const notify: WorkspaceFileChangeListener = (changes) => {
      if (active) for (const listener of listeners) listener(changes)
    }
    const revalidate = () => notify(null)
    void api.watch(scope, notify).then(
      (release) => {
        if (!active) return release()
        stop = release
        // Catch changes between the initial reads and the main process arming the watch.
        revalidate()
      },
      () => {
        if (active) fallback = window.setInterval(revalidate, 5000)
      }
    )
    window.addEventListener('focus', revalidate)
    return () => {
      active = false
      window.removeEventListener('focus', revalidate)
      window.clearInterval(fallback)
      stop?.()
    }
  }, [api, scope, listeners])

  return listeners
}
