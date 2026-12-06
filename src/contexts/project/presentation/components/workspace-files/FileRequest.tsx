import { useEffect, useState, type ReactNode } from 'react'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import { resolveUserFacingErrorMessage } from '../../../../../presentation/shared/errors/appErrorMessages'

type Result<T> = { value: T } | { error: unknown } | null

export function FileRequest<T>({
  load,
  delay = 0,
  children
}: {
  readonly load: () => Promise<T>
  readonly delay?: number
  readonly children: (value: T) => ReactNode
}) {
  const { t } = useI18n()
  const [result, setResult] = useState<Result<T>>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    const run = () => {
      void load().then(
        (value) => {
          if (active) setResult({ value })
        },
        (error) => {
          if (active) setResult({ error })
        }
      )
    }
    const timer = delay ? window.setTimeout(run, delay) : undefined
    if (!delay) run()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [load, delay, attempt])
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
