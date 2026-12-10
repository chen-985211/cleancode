import { useContext, type ReactNode } from 'react'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import { resolveUserFacingErrorMessage } from '../../../../../presentation/shared/errors/appErrorMessages'
import { useFileRequest, type FileRequestOptions, type FileRequestResult } from './useFileRequest'
import { WorkspaceFileUpdateListeners } from './useWorkspaceFileUpdates'

export function FileRequest<T>({
  load,
  children,
  ...options
}: FileRequestOptions & {
  readonly load: (signal: AbortSignal) => Promise<T>
  readonly children: (value: T) => ReactNode
}) {
  const listeners = useContext(WorkspaceFileUpdateListeners)
  const result = useFileRequest(load, options, listeners)
  return (
    <FileRequestContent result={result} kind={options.kind}>
      {children}
    </FileRequestContent>
  )
}

export function FileRequestContent<T>({
  result,
  kind,
  children
}: {
  readonly result: FileRequestResult<T>
  readonly kind: FileRequestOptions['kind']
  readonly children: (value: T) => ReactNode
}) {
  const { t } = useI18n()
  if (!result)
    return (
      <p className="workspace-files__notice" role="status">
        {t('workspaceFiles.loading')}
      </p>
    )
  if ('error' in result)
    return (
      <div className="workspace-files__notice" role="alert">
        {resolveUserFacingErrorMessage(
          result.error,
          kind === 'git' || kind === 'revision'
            ? 'error.WORKSPACE_GIT_UNAVAILABLE'
            : 'error.WORKSPACE_FILE_UNAVAILABLE',
          t
        )}
        <button type="button" onClick={result.retry}>
          {t('workspaceFiles.retry')}
        </button>
      </div>
    )
  return <>{children(result.value)}</>
}
