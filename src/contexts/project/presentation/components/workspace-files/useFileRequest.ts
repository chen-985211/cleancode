import { useEffect, useState } from 'react'
import {
  isWorkspacePathAtOrBelow,
  workspaceFileParentPath,
  type WorkspaceFileChange,
  type WorkspaceFileChangeListener
} from '../../../application/dto/WorkspaceFiles'

export type FileRequestResult<T> = { value: T } | { error: unknown; retry: () => void } | null
type QueryKind = 'directory' | 'search' | 'git' | 'revision'

export interface FileRequestOptions {
  readonly kind: QueryKind
  readonly path?: string
  readonly delay?: number
}

function affectsQuery(change: WorkspaceFileChange, kind: QueryKind, path: string): boolean {
  if (kind === 'git') return true
  const atOrAbovePath = isWorkspacePathAtOrBelow(path, change.path)
  if (change.kind === 'content') return false
  return kind === 'search' || atOrAbovePath || workspaceFileParentPath(change.path) === path
}

export function useFileRequest<T>(
  load: ((signal: AbortSignal) => Promise<T>) | undefined,
  { kind, path = '', delay = 0 }: FileRequestOptions,
  listeners: Set<WorkspaceFileChangeListener> | null
) {
  const [result, setResult] = useState<FileRequestResult<T>>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!load) return
    const controller = new AbortController()
    const retry = () => {
      setResult(null)
      setAttempt((current) => current + 1)
    }
    let loading = false
    let pending = false
    let timer: number | undefined
    const run = () => {
      timer = undefined
      if (loading) {
        pending = true
        return
      }
      loading = true
      void load(controller.signal)
        .then(
          (value) => {
            if (!controller.signal.aborted) setResult({ value })
          },
          (error) => {
            if (!controller.signal.aborted) setResult({ error, retry })
          }
        )
        .finally(() => {
          loading = false
          if (!controller.signal.aborted && pending) {
            pending = false
            schedule()
          }
        })
    }
    const schedule = () => {
      if (delay) timer ??= window.setTimeout(run, delay)
      else run()
    }
    const onChange: WorkspaceFileChangeListener = (changes) => {
      if (!changes || changes.some((change) => affectsQuery(change, kind, path))) schedule()
    }
    if (kind !== 'revision') listeners?.add(onChange)
    // An external commit or stage may only touch Git metadata, outside the file-tree watch.
    const poll =
      kind === 'git'
        ? window.setInterval(() => {
            if (!document.hidden) schedule()
          }, 5000)
        : undefined
    schedule()
    return () => {
      controller.abort()
      listeners?.delete(onChange)
      window.clearTimeout(timer)
      window.clearInterval(poll)
    }
  }, [load, kind, path, delay, attempt, listeners])
  return result
}
