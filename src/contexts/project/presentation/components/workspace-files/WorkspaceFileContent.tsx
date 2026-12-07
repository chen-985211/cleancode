import {
  lazy,
  memo,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type CSSProperties
} from 'react'
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import { resolveUserFacingErrorMessage } from '../../../../../presentation/shared/errors/appErrorMessages'
import {
  isWorkspacePathAtOrBelow,
  workspaceFilePreviewLimitKiB,
  type WorkspaceFileChangeListener
} from '../../../application/dto/WorkspaceFiles'
import { FileSourceLines } from './FileSourceLines'
import {
  editorText,
  workspaceFileEditing,
  type WorkspaceFileDocument
} from './WorkspaceFileDocument'
import { WorkspaceFileUpdateListeners } from './useWorkspaceFileUpdates'

const HighlightedSource = lazy(() => import('./HighlightedSource'))

const FileEditor = memo(function FileEditor({
  model,
  path,
  text
}: {
  readonly model: WorkspaceFileDocument
  readonly path: string
  readonly text: string
}) {
  const { t } = useI18n()
  const input = useRef<HTMLTextAreaElement>(null)
  const paused = useSyncExternalStore(workspaceFileEditing.subscribe, workspaceFileEditing.isPaused)
  const lines = text.split('\n')
  const wrapped = lines.length <= 2000
  useLayoutEffect(() => {
    // Native edits already have the right value and selection. Replace it only on a disk refresh.
    if (input.current && input.current.value !== text) input.current.value = text
  }, [text])
  const plain = <FileSourceLines lines={lines} />
  return (
    <div className="workspace-file-editor__scroll">
      <div
        className="workspace-file-editor"
        data-wrap={wrapped}
        style={
          wrapped
            ? undefined
            : ({
                '--cc-file-gutter': Math.max(4.3, String(lines.length).length) + 'ch'
              } as CSSProperties)
        }
      >
        <div className="workspace-file-editor__highlight" aria-hidden="true">
          {wrapped ? (
            text.length > 65536 ? (
              plain
            ) : (
              <Suspense fallback={plain}>
                <HighlightedSource path={path} text={text} />
              </Suspense>
            )
          ) : (
            <div className="workspace-file-code">
              <pre className="workspace-file-code__numbers">
                {lines.map((_, i) => i + 1).join('\n')}
              </pre>
              <pre className="workspace-file-code__source">
                <code>{text}</code>
              </pre>
            </div>
          )}
        </div>
        <textarea
          ref={input}
          readOnly={paused}
          className="workspace-file-editor__input"
          aria-label={t('workspaceFiles.edit', { path })}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          wrap={wrapped ? 'soft' : 'off'}
          onChange={(event) => {
            if (!model.edit(event.currentTarget.value)) event.currentTarget.value = text
          }}
          onCompositionStart={() => model.setComposing(true)}
          onCompositionEnd={() => model.setComposing(false)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) event.stopPropagation()
          }}
        />
      </div>
    </div>
  )
})

export function WorkspaceFileContent({
  model,
  path
}: {
  readonly model: WorkspaceFileDocument
  readonly path: string
}) {
  const { t } = useI18n()
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot)
  const listeners = useContext(WorkspaceFileUpdateListeners)
  useEffect(() => {
    const changed: WorkspaceFileChangeListener = (changes) => {
      if (!changes || changes.some((change) => isWorkspacePathAtOrBelow(path, change.path)))
        void model.refresh()
    }
    listeners?.add(changed)
    model.activate()
    return () => {
      listeners?.delete(changed)
    }
  }, [listeners, model, path])
  const { preview, draft, conflict, saveError, readError } = state
  if (readError && draft === null)
    return (
      <div className="workspace-files__notice" role="alert">
        {resolveUserFacingErrorMessage(readError, 'error.WORKSPACE_FILE_UNAVAILABLE', t)}
        <button type="button" onClick={() => void model.refresh()}>
          {t('workspaceFiles.retry')}
        </button>
      </div>
    )
  if (!preview)
    return (
      <p className="workspace-files__notice" role="status">
        {t('workspaceFiles.loading')}
      </p>
    )
  if (preview.kind !== 'text')
    return (
      <div className="workspace-files__empty">
        <FileTextIcon size={28} aria-hidden="true" />
        {t(preview.kind === 'binary' ? 'workspaceFiles.binary' : 'workspaceFiles.tooLarge', {
          limit: workspaceFilePreviewLimitKiB
        })}
      </div>
    )
  return (
    <>
      {conflict || saveError || readError ? (
        <div className="workspace-files__save-issue" role="alert">
          <span>
            {conflict
              ? t('workspaceFiles.conflict')
              : resolveUserFacingErrorMessage(
                  saveError ?? readError,
                  saveError
                    ? 'error.WORKSPACE_FILE_SAVE_FAILED'
                    : 'error.WORKSPACE_FILE_UNAVAILABLE',
                  t
                )}
          </span>
          <div>
            {conflict?.kind === 'text' && conflict.detachedHead === preview.detachedHead && (
              <button type="button" disabled={state.saving} onClick={() => void model.save(true)}>
                {t('workspaceFiles.overwrite')}
              </button>
            )}
            {!conflict && (
              <button type="button" onClick={() => void model.save()}>
                {t('workspaceFiles.retry')}
              </button>
            )}
            <button type="button" disabled={state.saving} onClick={() => model.reload()}>
              {t(conflict ? 'workspaceFiles.reload' : 'workspaceFiles.discard')}
            </button>
          </div>
        </div>
      ) : null}
      <FileEditor model={model} path={path} text={editorText(draft ?? preview.text)} />
    </>
  )
}
