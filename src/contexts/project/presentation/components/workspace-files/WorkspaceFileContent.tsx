import {
  lazy,
  memo,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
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
  awaitingRefresh,
  path,
  text
}: {
  readonly location?: WorkspaceSourceLocation
  readonly awaitingRefresh: boolean
  readonly model: WorkspaceFileDocument
  readonly path: string
  readonly text: string
}) {
  const { t } = useI18n()
  const input = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const paused = useSyncExternalStore(workspaceFileEditing.subscribe, workspaceFileEditing.isPaused)
  const lines = text.split('\n')
  const wrapped = lines.length <= 2000
  useLayoutEffect(() => {
    // Native edits already have the right value and selection. Replace it only on a disk refresh.
    if (input.current && input.current.value !== text) input.current.value = text
  }, [text])
  const [edited, setEdited] = useState<WorkspaceSourceLocation>()
  const match = useMemo(
    () =>
      location && !awaitingRefresh && location !== edited
        ? locateWorkspaceSource(text, location)
        : undefined,
    [location, text, edited, awaitingRefresh]
  )
  const range = match?.range
  const visited = useRef<WorkspaceSourceLocation>(undefined)
  useLayoutEffect(() => {
    const editor = input.current
    const container = scroll.current
    if (!editor || !container || !location || match === undefined || visited.current === location)
      return
    visited.current = location
    // Keep the caret collapsed. Highlighting belongs to the syntax layer so typing
    // cannot replace the referenced block and native selection still works.
    if (match) {
      editor.focus({ preventScroll: true })
      editor.setSelectionRange(match.start, match.start)
    }
    container.scrollLeft = 0
    const row = container.querySelector<HTMLElement>('[data-source-line="start"]')
    if (!row) {
      container.scrollTop = 0
      return
    }
    // Measure the rendered offset, including any wrapped lines above the target.
    const top =
      row.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
    const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || 0
    container.scrollTop = Math.max(0, top - Math.min(2 * lineHeight, container.clientHeight * 0.18))
  }, [location, match])
  const plain = <FileSourceLines lines={lines} range={range} />
  return (
    <div className="workspace-file-editor__scroll" ref={scroll}>
      {match === null && (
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
                <HighlightedSource path={path} text={text} range={range} />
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
              {range && (
                <div
                  data-source-line="start"
                  className="workspace-file-source-band"
                  style={{
                    top: `calc(8px + ${range.line - 1}lh)`,
                    height: `${range.endLine - range.line + 1}lh`
                  }}
                />
              )}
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
            else if (location) setEdited(location)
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
  // Inactive tabs retain the last disk snapshot. A local draft is already authoritative.
  const [awaitingRefresh, setAwaitingRefresh] = useState(
    () => state.preview?.kind === 'text' && state.draft === null
  )
  const listeners = useContext(WorkspaceFileUpdateListeners)
  useEffect(() => {
    const changed: WorkspaceFileChangeListener = (changes) => {
      if (!changes || changes.some((change) => isWorkspacePathAtOrBelow(path, change.path)))
        void model.refresh()
    }
    listeners?.add(changed)
    let active = true
    void model.activate().then(() => {
      if (active) setAwaitingRefresh(false)
    })
    return () => {
      active = false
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
        <FileEditor
          location={location}
          awaitingRefresh={awaitingRefresh}
          model={model}
          path={path}
          text={text}
        />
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
