import { useContext, useEffect, useState, type ReactNode } from 'react'
import {
  isWorkspacePathAtOrBelow,
  workspaceFileParentPath,
  type WorkspaceFileChange,
  type WorkspaceFileChangeListener
} from '../../../application/dto/WorkspaceFiles'
import { WorkspaceFileUpdateListeners } from './useWorkspaceFileUpdates'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import { resolveUserFacingErrorMessage } from '../../../../../presentation/shared/errors/appErrorMessages'

type Result<T> = { value: T } | { error: unknown } | null
type QueryKind = 'directory' | 'search'

function affectsQuery(change: WorkspaceFileChange, kind: QueryKind, path: string): boolean {
  const atOrAbovePath = isWorkspacePathAtOrBelow(path, change.path)
  if (change.kind === 'content') return false
  return kind === 'search' || atOrAbovePath || workspaceFileParentPath(change.path) === path
}

export function FileRequest<T>({
  load,
  kind,
  path = '',
  delay = 0,
  children
}: {
  readonly load: (signal: AbortSignal) => Promise<T>
  readonly kind: QueryKind
  readonly path?: string
  readonly delay?: number
  readonly children: (value: T) => ReactNode
}) {
  const { t } = useI18n()
  const [result, setResult] = useState<Result<T>>(null)
  const [attempt, setAttempt] = useState(0)
  const listeners = useContext(WorkspaceFileUpdateListeners)
  useEffect(() => {
    const controller = new AbortController()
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
            if (!controller.signal.aborted) setResult({ error })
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
    listeners?.add(onChange)
    schedule()
    return () => {
      controller.abort()
      listeners?.delete(onChange)
      window.clearTimeout(timer)
    }
  }, [load, kind, path, delay, attempt, listeners])
  if (!result)
    return (
      <p className="workspace-files__notice" role="status">
        {t('workspaceFiles.loading')}
      </p>
    )
  if ('error' in result)
    return (
      <div className="workspace-files__notice" role="alert">
        {resolveUserFacingErrorMessage(result.error, 'error.WORKSPACE_FILE_UNAVAILABLE', t)}
        <button
          type="button"
          onClick={() => {
            setResult(null)
            setAttempt((current) => current + 1)
          }}
        >
          {t('workspaceFiles.retry')}
        </button>
      </div>
    )
  return <>{children(result.value)}</>
}
