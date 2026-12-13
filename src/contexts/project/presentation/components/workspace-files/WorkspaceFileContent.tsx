import {
  lazy,
  memo,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties
} from 'react'
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import { resolveUserFacingErrorMessage } from '../../../../../presentation/shared/errors/appErrorMessages'
import {
  isWorkspacePathAtOrBelow,
  workspaceFilePreviewLimitKiB,
  type WorkspaceFileChangeListener,
  type WorkspaceFilesApi
} from '../../../application/dto/WorkspaceFiles'
import { locateWorkspaceSource, type WorkspaceSourceLocation } from './workspaceSourceLocation'
import { FileSourceLines } from './FileSourceLines'
import {
  editorText,
  workspaceFileEditing,
  type WorkspaceFileDocument
} from './WorkspaceFileDocument'
import { WorkspaceFileUpdateListeners } from './useWorkspaceFileUpdates'
import { WorkspaceMediaView } from './WorkspaceMediaView'

const HighlightedSource = lazy(() => import('./HighlightedSource'))
const WorkspaceMarkdown = lazy(() => import('./WorkspaceMarkdown'))

const FileEditor = memo(function FileEditor({
  model,
  location,
  path,
  text
}: {
  readonly location?: WorkspaceSourceLocation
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
  const visited = useRef<WorkspaceSourceLocation>(undefined)
  const [unresolved, setUnresolved] = useState<WorkspaceSourceLocation>()
  useLayoutEffect(() => {
    const editor = input.current
    if (!editor || !location || visited.current === location) return
    visited.current = location
    const match = locateWorkspaceSource(editor.value, location)
    setUnresolved(match ? undefined : location)
    if (!match) return
    editor.focus({ preventScroll: true })
    editor.setSelectionRange(match.start, match.end)
    const container = editor.closest('.workspace-file-editor__scroll')
    const row = container?.querySelector('[data-line="' + match.line + '"]')
    if (row) row.scrollIntoView?.({ block: 'center' })
    else if (container)
      container.scrollTop = Math.max(
        0,
        (match.line - 1) * parseFloat(getComputedStyle(editor).lineHeight) -
          container.clientHeight / 2
      )
  }, [location])
  const plain = <FileSourceLines lines={lines} />
  return (
    <div className="workspace-file-editor__scroll">
      {location && unresolved === location && (
        <div role="alert" className="workspace-files__notice">
          {t('workspaceFiles.locationUnavailable')}
        </div>
      )}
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
  location,
  path,
  api,
  documentFormat,
  showSource,
  onSourceChange,
  onOpenFile
}: {
  readonly location?: WorkspaceSourceLocation
  readonly model: WorkspaceFileDocument
  readonly path: string
  readonly api: WorkspaceFilesApi
  readonly documentFormat?: 'markdown' | 'svg'
  readonly showSource: boolean
  readonly onSourceChange: (source: boolean) => void
  readonly onOpenFile: (path: string) => void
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
      model.leavePreview()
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
  if (preview.kind === 'media')
    return <WorkspaceMediaView mimeType={preview.mimeType} content={preview.bytes} label={path} />
  if (preview.kind !== 'text')
    return (
      <div className="workspace-files__empty">
        <FileTextIcon size={28} aria-hidden="true" />
        {preview.kind === 'binary'
          ? t('workspaceFiles.binary')
          : preview.limitMiB
            ? t('workspaceFiles.mediaTooLarge', { limit: preview.limitMiB })
            : t('workspaceFiles.tooLarge', { limit: workspaceFilePreviewLimitKiB })}
      </div>
    )
  const text = editorText(draft ?? preview.text)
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
      {documentFormat && (
        <div
          className="workspace-file-modes"
          role="group"
          aria-label={t('workspaceFiles.viewMode')}
        >
          <button type="button" aria-pressed={!showSource} onClick={() => onSourceChange(false)}>
            {t('workspaceFiles.preview')}
          </button>
          <button type="button" aria-pressed={showSource} onClick={() => onSourceChange(true)}>
            {t('workspaceFiles.source')}
          </button>
        </div>
      )}
      {showSource || !documentFormat ? (
        <FileEditor location={location} model={model} path={path} text={text} />
      ) : documentFormat === 'svg' ? (
        <WorkspaceMediaView content={text} mimeType="image/svg+xml" label={path} />
      ) : (
        <Suspense
          fallback={
            <p className="workspace-files__notice" role="status">
              {t('workspaceFiles.loading')}
            </p>
          }
        >
          <WorkspaceMarkdown api={api} target={model.target} text={text} onOpenFile={onOpenFile} />
        </Suspense>
      )}
    </>
  )
}
