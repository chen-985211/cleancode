import { useSyncExternalStore, type KeyboardEvent, type Ref } from 'react'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import { WorkspaceFileIcon } from './WorkspaceFileIcon'
import type { WorkspaceFileDocument } from './WorkspaceFileDocument'
import { editorTabId, editorTabPath, type WorkspaceEditorTab } from './workspaceEditorTab'

export function WorkspaceEditorTabStrip({
  ref,
  id,
  tabs,
  activeId,
  tabStop,
  documents,
  onActivate,
  onClose,
  onTabKey
}: {
  readonly ref: Ref<HTMLDivElement>
  readonly id: string
  readonly tabs: readonly WorkspaceEditorTab[]
  readonly activeId: string | null
  readonly tabStop: string | null
  readonly documents: ReadonlyMap<string, WorkspaceFileDocument>
  readonly onActivate: (id: string) => void
  readonly onClose: (tab: WorkspaceEditorTab) => void
  readonly onTabKey: (event: KeyboardEvent<HTMLButtonElement>, tab: WorkspaceEditorTab) => void
}) {
  const { t } = useI18n()
  return (
    <div
      className="workspace-files__tabs"
      ref={ref}
      role="tablist"
      aria-label={t('workspaceFiles.tabs')}
    >
      {tabs.map((tab, index) => {
        const key = editorTabId(tab)
        const path = editorTabPath(tab)
        const comparison = typeof tab === 'string' ? undefined : tab.comparison
        const revision = typeof comparison === 'object' ? comparison.commit : undefined
        const suffix =
          revision?.slice(0, 8) ??
          (comparison &&
            t(comparison === 'working' ? 'workspaceGit.tabWorking' : 'workspaceGit.tabStaged'))
        const source = revision
          ? t('workspaceGit.atCommit', { commit: revision })
          : comparison &&
            t(comparison === 'working' ? 'workspaceGit.workingDiff' : 'workspaceGit.stagedDiff')
        const previousPath = typeof tab === 'string' ? undefined : tab.change.previousPath
        const label = source
          ? t('workspaceGit.diff', {
              path: previousPath ? previousPath + ' → ' + path : path,
              source
            })
          : path
        const active = activeId === key
        return (
          <div key={key} className="workspace-files__tab" data-active={active}>
            <button
              role="tab"
              type="button"
              title={label}
              aria-label={label}
              data-tab-id={key}
              id={id + '-tab-' + index}
              aria-selected={active}
              tabIndex={tabStop === key ? 0 : -1}
              aria-controls={active ? id + '-preview' : undefined}
              onClick={() => onActivate(key)}
              onKeyDown={(event) => onTabKey(event, tab)}
            >
              <WorkspaceFileIcon path={path} />
              {typeof tab === 'string' && <FileSaveIndicator model={documents.get(tab)!} />}
              <span className="workspace-files__tab-name">{path.split('/').at(-1)}</span>
              {suffix && <span className="workspace-files__tab-source">{suffix}</span>}
            </button>
            <button
              className="workspace-files__close-tab"
              type="button"
              aria-label={t('workspaceFiles.closeTab', { path: label })}
              onClick={() => onClose(tab)}
            >
              <XIcon size={12} aria-hidden="true" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

function FileSaveIndicator({ model }: { readonly model: WorkspaceFileDocument }) {
  const { t } = useI18n()
  const { draft, saving, conflict, saveError, readError } = useSyncExternalStore(
    model.subscribe,
    model.getSnapshot
  )
  if (draft === null && !saving) return null
  const problem = Boolean(conflict || saveError || readError)
  const label = t(
    problem
      ? 'workspaceFiles.needsAttention'
      : saving
        ? 'workspaceFiles.saving'
        : 'workspaceFiles.unsaved'
  )
  return (
    <span
      className="workspace-files__dirty"
      data-issue={problem}
      role="img"
      aria-label={label}
      title={label}
    />
  )
}
