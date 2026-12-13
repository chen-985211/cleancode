import {
  Activity,
  useCallback,
  useId,
  useLayoutEffect,
  useImperativeHandle,
  useMemo,
  type Ref,
  useRef,
  useState,
  type KeyboardEvent
} from 'react'
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight'
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText'
import { FilesIcon } from '@phosphor-icons/react/dist/csr/Files'
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import { GitBranchIcon } from '@phosphor-icons/react/dist/csr/GitBranch'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import { RightPanelResizeHandle } from '../../../../../presentation/shared/components/RightPanelResizeHandle'
import type { WorkspaceFileScope, WorkspaceFilesApi } from '../../../application/dto/WorkspaceFiles'
import type { WorkspaceGitApi } from '../../../application/dto/WorkspaceGit'
import { WorkspaceGitSidebar } from './WorkspaceGitSidebar'
import { WorkspaceGitDiff } from './WorkspaceGitDiff'
import { FileRequestContent } from './FileRequest'
import { useFileRequest } from './useFileRequest'
import { WorkspaceFileTree } from './WorkspaceFileTree'
import { WorkspaceFileLayoutToggle, type WorkspaceFileLayout } from './WorkspaceFileLayoutToggle'
import { openWorkspaceFileDocument, type WorkspaceFileDocument } from './WorkspaceFileDocument'
import { WorkspaceEditorTabStrip } from './WorkspaceEditorTabStrip'
import { editorTabId, editorTabPath, type WorkspaceEditorTab } from './workspaceEditorTab'
import type { WorkspaceSourceLocation } from './workspaceSourceLocation'
import { WorkspaceFileContent } from './WorkspaceFileContent'
import { workspaceFileLanguage } from './workspaceFileLanguage'
import { WorkspaceFileIconSprite } from './WorkspaceFileIcon'
import { WorkspaceFileUpdateListeners, useWorkspaceFileUpdates } from './useWorkspaceFileUpdates'
import type { WorkspaceFilesSize } from './useWorkspaceFilesSize'

const minFileTreeWidth = 200
const maxFileTreeRatio = 0.6
const maxBadgeCount = 999

interface EditorTabs {
  readonly tabs: readonly WorkspaceEditorTab[]
  readonly activeId: string | null
}

export interface WorkspaceFileTabs extends EditorTabs {
  readonly view: 'files' | 'git'
  readonly sourceModes: { readonly markdown: boolean; readonly svg: boolean }
}

export interface WorkspaceFilesPanelLayout {
  readonly element: HTMLElement
  readonly width: number
}

export function WorkspaceFilesPanel({
  api,
  gitApi,
  scope,
  initialTabs,
  onTabsChange,
  size: { panel: panelSize, tree: treeSize },
  workspaceName,
  onPanelLayoutChange,
  onClose,
  ref
}: {
  readonly ref?: Ref<{ close: () => void; open: (location: WorkspaceSourceLocation) => void }>
  readonly api: WorkspaceFilesApi
  readonly gitApi?: WorkspaceGitApi
  readonly scope: WorkspaceFileScope
  readonly initialTabs?: WorkspaceFileTabs
  readonly onTabsChange?: (tabs: WorkspaceFileTabs) => void
  readonly size: WorkspaceFilesSize
  readonly workspaceName: string
  readonly onPanelLayoutChange?: (layout: WorkspaceFilesPanelLayout | null) => void
  readonly onClose: () => void
}) {
  const { t, locale } = useI18n()
  const updates = useWorkspaceFileUpdates(api, scope)
  const readOverview = useMemo(() => gitApi && (() => gitApi.overview(scope)), [gitApi, scope])
  const gitStatus = useFileRequest(readOverview, { kind: 'git', delay: 100 }, updates)
  const changeCount = useMemo(() => {
    if (!gitStatus || !('value' in gitStatus) || gitStatus.value.kind !== 'repository') return 0
    const { staged, working } = gitStatus.value
    return new Set([...staged, ...working].map((change) => change.path)).size
  }, [gitStatus])
  const countLabel = changeCount
    ? t('workspaceGit.changedFiles', { count: changeCount })
    : undefined
  const [{ tabs, activeId }, setEditors] = useState<EditorTabs>(() => ({
    tabs: initialTabs?.tabs ?? [],
    activeId: initialTabs?.activeId ?? null
  }))
  const activeIndex = tabs.findIndex((tab) => editorTabId(tab) === activeId)
  const activeTab = tabs[activeIndex] ?? null
  const activeFile = typeof activeTab === 'string' ? activeTab : null
  const selection = typeof activeTab === 'string' ? null : activeTab
  const displayedPath = activeTab && editorTabPath(activeTab)
  const [view, setView] = useState(initialTabs?.view ?? 'files')
  const gitView = view === 'git' && Boolean(gitApi)
  const [sourceModes, setSourceModes] = useState(
    initialTabs?.sourceModes ?? { markdown: false, svg: false }
  )
  const [documents] = useState(() => {
    const models = new Map<string, WorkspaceFileDocument>()
    for (const tab of tabs) {
      if (typeof tab === 'string')
        models.set(tab, openWorkspaceFileDocument(api, { ...scope, path: tab }))
    }
    return models
  })
  useLayoutEffect(
    () => () => {
      for (const doc of documents.values()) doc.suspend()
    },
    [documents]
  )
  useLayoutEffect(() => {
    onTabsChange?.({ tabs, activeId, sourceModes, view })
  }, [tabs, activeId, sourceModes, view, onTabsChange])
  const documentFormat =
    activeFile && workspaceFileLanguage(activeFile) === 'markdown'
      ? 'markdown'
      : activeFile && /\.svg$/i.test(activeFile)
        ? 'svg'
        : undefined
  const [query, setQuery] = useState('')
  const [fileLayout, setFileLayout] = useState<WorkspaceFileLayout>('tree')
  const [treeOpen, setTreeOpen] = useState<boolean | null>(null)
  const [measuredWidth, setMeasuredWidth] = useState(0)
  const contentWidth = measuredWidth || panelSize.width
  const canSplit = contentWidth >= 448
  const compact = contentWidth > 0 && !canSplit
  const maxTreeWidth = Math.floor(contentWidth * maxFileTreeRatio)
  const treeWidth = Math.min(maxTreeWidth, Math.max(minFileTreeWidth, treeSize.width))
  const panel = useRef<HTMLElement>(null)
  const closingPanel = useRef(false)
  const preview = useRef<HTMLElement>(null)
  const focusPreview = useRef(false)
  const compactLayout = useRef(compact)
  const restoreTreeFocus = useRef(false)
  const filter = useRef<HTMLInputElement>(null)
  const filesButton = useRef<HTMLButtonElement>(null)
  const gitButton = useRef<HTMLButtonElement>(null)
  const viewButton = gitView ? gitButton : filesButton
  const listFocus = gitView ? gitButton : filter
  const tabList = useRef<HTMLDivElement>(null)
  const [tabStop, setTabStop] = useState(activeId)
  const id = useId()
  const segments = displayedPath?.split('/') ?? []
  const showTree = treeOpen ?? (!displayedPath || !compact)

  useLayoutEffect(() => {
    if (!panel.current || !onPanelLayoutChange) return
    onPanelLayoutChange({ element: panel.current, width: panelSize.width })
    return () => onPanelLayoutChange(null)
  }, [onPanelLayoutChange, panelSize.width])

  const treeHandleRef = useCallback((handle: HTMLDivElement | null) => {
    if (handle) {
      return () => {
        restoreTreeFocus.current = handle === handle.ownerDocument.activeElement
      }
    }
  }, [])

  useLayoutEffect(() => {
    compactLayout.current = compact
    if (restoreTreeFocus.current && document.activeElement === document.body) {
      const target = showTree ? listFocus.current : (preview.current ?? viewButton.current)
      target?.focus({ preventScroll: true })
    }
    restoreTreeFocus.current = false
  }, [compact, showTree, listFocus, viewButton])

  useLayoutEffect(() => {
    const focused = document.activeElement
    if (focused === document.body || focused?.matches('.workspace-files-trigger')) {
      const target =
        preview.current ??
        (gitButton.current?.getAttribute('aria-expanded') === 'true'
          ? gitButton.current
          : filter.current)
      target?.focus({ preventScroll: true })
    }
  }, [])

  useLayoutEffect(() => {
    const focused = document.activeElement
    if (
      !displayedPath &&
      focused !== viewButton.current &&
      (focused === document.body || panel.current?.contains(focused))
    ) {
      const target = showTree ? listFocus.current : viewButton.current
      target?.focus({ preventScroll: true })
    } else if (focusPreview.current && !showTree) {
      preview.current?.focus({ preventScroll: true })
    }
    focusPreview.current = false
  }, [displayedPath, activeId, showTree, listFocus, viewButton])
  useLayoutEffect(() => {
    const element = panel.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      setMeasuredWidth(element.clientWidth)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    tabList.current
      ?.querySelector('[data-active="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [activeId, contentWidth, locale])
  useLayoutEffect(() => {
    const list = tabList.current
    if (!list) return
    const update = () => {
      const available = availableFileTabs(list)
      const entry = available.find((tab) => tab.dataset.tabId === activeId) ?? available[0]
      setTabStop(entry?.dataset.tabId ?? null)
    }
    update()
    const isolation = new MutationObserver(update)
    isolation.observe(list, { subtree: true, attributeFilter: ['inert', 'aria-hidden'] })
    return () => isolation.disconnect()
  }, [activeId, tabs])

  const [jump, setJump] = useState<WorkspaceSourceLocation>()
  const select = useCallback(
    (tab: WorkspaceEditorTab) => {
      setJump(undefined)
      if (typeof tab === 'string' && !documents.has(tab))
        documents.set(tab, openWorkspaceFileDocument(api, { ...scope, path: tab }))
      focusPreview.current = compactLayout.current
      const key = editorTabId(tab)
      setEditors((current) => {
        if (current.activeId === key) return current
        const exists = current.tabs.some((item) => editorTabId(item) === key)
        return { tabs: exists ? current.tabs : [...current.tabs, tab], activeId: key }
      })
      setTreeOpen(null)
    },
    [api, scope, documents]
  )

  function openSource(sourceLocation: WorkspaceSourceLocation) {
    const { path } = sourceLocation
    setView('files')
    select(path)
    focusPreview.current = false
    const format =
      workspaceFileLanguage(path) === 'markdown'
        ? 'markdown'
        : /\.svg$/i.test(path)
          ? 'svg'
          : undefined
    if (format) setSourceModes((current) => ({ ...current, [format]: true }))
    setJump(sourceLocation)
  }

  function activateTab(key: string) {
    setJump(undefined)
    setEditors((current) => (current.activeId === key ? current : { ...current, activeId: key }))
    if (compact) setTreeOpen(false)
  }

  function toggleView(next: typeof view) {
    if (next === view) {
      focusPreview.current = compact && showTree
      setTreeOpen(!showTree)
    } else {
      setView(next)
      setTreeOpen(true)
    }
  }

  function closePanel() {
    if (closingPanel.current) return
    const pending = Array.from(documents.entries()).filter(([, doc]) => doc.pending)
    if (!pending.length) return onClose()
    closingPanel.current = true
    void Promise.all(pending.map(async ([path, doc]) => ((await doc.finish()) ? null : path))).then(
      (results) => {
        closingPanel.current = false
        if (!panel.current) return
        const failed = results.find((path) => path !== null && documents.has(path))
        if (failed) activateTab(editorTabId(failed))
        else closePanel()
      }
    )
  }

  useImperativeHandle(ref, () => ({ close: closePanel, open: openSource }))

  function closeTab(tab: WorkspaceEditorTab) {
    if (typeof tab === 'string') {
      const model = documents.get(tab)
      if (model?.pending) {
        void model.finish().then((saved) => {
          if (!panel.current || documents.get(tab) !== model) return
          if (saved) removeTab(tab)
          else activateTab(editorTabId(tab))
        })
        return
      }
    }
    removeTab(tab)
  }

  function removeTab(tab: WorkspaceEditorTab) {
    if (typeof tab === 'string') documents.delete(tab)
    const key = editorTabId(tab)
    const buttons = availableFileTabs(tabList.current)
    const index = buttons.findIndex((button) => button.dataset.tabId === key)
    const neighbor = buttons[index + 1] ?? buttons[index - 1]
    const neighborId = neighbor?.dataset.tabId
    setEditors((current) => {
      const remaining = current.tabs.filter((item) => editorTabId(item) !== key)
      if (current.activeId !== key) return { ...current, tabs: remaining }
      const next =
        remaining.find((item) => editorTabId(item) === neighborId) ??
        remaining[current.tabs.findIndex((item) => editorTabId(item) === key)] ??
        remaining.at(-1)
      return { tabs: remaining, activeId: next ? editorTabId(next) : null }
    })
    if (tabList.current?.querySelectorAll('[role="tab"]').length === 1) setTreeOpen(true)
    const focus =
      buttons.find(
        (button) => button.dataset.tabId !== key && button.getAttribute('aria-selected') === 'true'
      ) ??
      neighbor ??
      listFocus.current
    focus?.focus()
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, tab: WorkspaceEditorTab) {
    if (event.key === 'Delete') {
      event.preventDefault()
      closeTab(tab)
      return
    }
    const available = availableFileTabs(tabList.current)
    const index = available.indexOf(event.currentTarget)
    if (index < 0) return
    const next = {
      ArrowLeft: (index + available.length - 1) % available.length,
      ArrowRight: (index + 1) % available.length,
      Home: 0,
      End: available.length - 1
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    activateTab(available[next].dataset.tabId!)
    available[next].focus()
  }

  return (
    <aside
      ref={panel}
      className="workspace-files-panel"
      style={{ width: panelSize.width }}
      id="workspace-files-panel"
      aria-label={t('workspaceFiles.title')}
      data-shortcut-capture=""
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (
          (activeTab || gitView) &&
          (event.metaKey || event.ctrlKey) &&
          !event.shiftKey &&
          !event.altKey &&
          event.key.toLowerCase() === 's'
        ) {
          event.preventDefault()
          event.stopPropagation()
          if (activeFile) void documents.get(activeFile)?.save()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          closePanel()
        }
      }}
    >
      <RightPanelResizeHandle
        {...panelSize}
        className="workspace-files__resize"
        controls="workspace-files-panel"
        label={t('workspaceFiles.resize')}
      />
      <WorkspaceFileIconSprite />
      <header className="workspace-files__header">
        {tabs.length ? (
          <WorkspaceEditorTabStrip
            ref={tabList}
            id={id}
            tabs={tabs}
            activeId={activeId}
            tabStop={tabStop}
            documents={documents}
            onActivate={activateTab}
            onClose={closeTab}
            onTabKey={handleTabKey}
          />
        ) : (
          <h2>
            {gitView ? (
              <GitBranchIcon size={17} aria-hidden="true" />
            ) : (
              <FilesIcon size={17} aria-hidden="true" />
            )}
            {t(gitView ? 'workspaceGit.title' : 'workspaceFiles.title')}
          </h2>
        )}
        <button
          className="icon-button"
          type="button"
          title={t('workspaceFiles.close')}
          aria-label={t('workspaceFiles.close')}
          onClick={closePanel}
        >
          <XIcon size={17} />
        </button>
      </header>
      <div className="workspace-files__bar">
        <div className="workspace-files__path" title={[workspaceName, ...segments].join(' / ')}>
          <span className="workspace-files__ancestors">
            {[workspaceName, ...segments.slice(0, -1)].join(' / ')}
          </span>
          {displayedPath && (
            <>
              <CaretRightIcon size={11} aria-hidden="true" />
              <strong>{segments.at(-1)}</strong>
            </>
          )}
        </div>
        {gitApi && (
          <button
            ref={gitButton}
            type="button"
            className="icon-button"
            title={[t('workspaceGit.title'), countLabel].filter(Boolean).join('\n')}
            aria-label={t('workspaceGit.title')}
            aria-description={countLabel}
            aria-controls={id + '-tree'}
            aria-expanded={gitView && showTree}
            aria-pressed={gitView && showTree}
            onClick={() => toggleView('git')}
          >
            <GitBranchIcon size={24} aria-hidden="true" />
            {changeCount > 0 && (
              <span className="workspace-files__change-count" aria-hidden="true">
                {changeCount > maxBadgeCount
                  ? t('workspaceGit.countOverflow', { limit: maxBadgeCount })
                  : changeCount}
              </span>
            )}
          </button>
        )}
        <button
          ref={filesButton}
          className="icon-button"
          type="button"
          title={t('workspaceFiles.list')}
          aria-label={t('workspaceFiles.list')}
          aria-controls={id + '-tree'}
          aria-expanded={!gitView && showTree}
          aria-pressed={!gitView && showTree}
          onClick={() => toggleView('files')}
        >
          <FilesIcon size={24} aria-hidden="true" />
        </button>
      </div>
      <WorkspaceFileUpdateListeners.Provider value={updates}>
        <div className="workspace-files__body" data-compact={compact}>
          {activeTab ? (
            <section
              key={activeId}
              ref={preview}
              hidden={compact && showTree}
              className="workspace-files__preview"
              role="tabpanel"
              id={id + '-preview'}
              aria-labelledby={id + '-tab-' + activeIndex}
              tabIndex={0}
            >
              {typeof activeTab === 'string' ? (
                <WorkspaceFileContent
                  model={documents.get(activeTab)!}
                  location={jump?.path === activeTab ? jump : undefined}
                  path={activeTab}
                  api={api}
                  documentFormat={documentFormat}
                  showSource={documentFormat ? sourceModes[documentFormat] : true}
                  onSourceChange={(source) => {
                    if (documentFormat)
                      setSourceModes((current) => ({ ...current, [documentFormat]: source }))
                  }}
                  onOpenFile={select}
                />
              ) : (
                gitApi && (
                  <WorkspaceGitDiff
                    api={gitApi}
                    scope={scope}
                    selection={activeTab}
                    overview={gitStatus}
                  />
                )
              )}
            </section>
          ) : (
            <div hidden={compact && showTree} className="workspace-files__empty">
              <FileTextIcon size={32} weight="light" aria-hidden="true" />
              {t(gitView ? 'workspaceGit.select' : 'workspaceFiles.select')}
            </div>
          )}
          <div
            className="workspace-files__browser"
            id={id + '-tree'}
            hidden={!showTree}
            style={compact ? undefined : { width: treeWidth }}
          >
            {showTree && canSplit && (
              <RightPanelResizeHandle
                ref={treeHandleRef}
                className="workspace-files__resize"
                controls={id + '-tree'}
                label={t('workspaceFiles.resizeTree')}
                width={treeWidth}
                minWidth={minFileTreeWidth}
                maxWidth={maxTreeWidth}
                onResize={treeSize.onResize}
                onReset={treeSize.onReset}
              />
            )}
            {gitApi && (
              <Activity mode={gitView ? 'visible' : 'hidden'}>
                <FileRequestContent kind="git" result={gitStatus}>
                  {(overview) => (
                    <WorkspaceGitSidebar
                      overview={overview}
                      api={gitApi}
                      scope={scope}
                      selected={selection}
                      onSelect={select}
                    />
                  )}
                </FileRequestContent>
              </Activity>
            )}
            <Activity mode={gitView || !showTree ? 'hidden' : 'visible'}>
              <div className="workspace-files__file-list">
                <div className="workspace-files__filter-bar">
                  <label className="workspace-files__filter">
                    <MagnifyingGlassIcon size={15} aria-hidden="true" />
                    <input
                      type="search"
                      ref={filter}
                      aria-label={t('workspaceFiles.filter')}
                      placeholder={t('workspaceFiles.filter')}
                      maxLength={256}
                      autoComplete="off"
                      spellCheck={false}
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </label>
                  <WorkspaceFileLayoutToggle layout={fileLayout} onChange={setFileLayout} />
                </div>
                <WorkspaceFileTree
                  layout={fileLayout}
                  api={api}
                  scope={scope}
                  query={query.trim()}
                  selected={activeFile}
                  onSelect={select}
                />
              </div>
            </Activity>
          </div>
        </div>
      </WorkspaceFileUpdateListeners.Provider>
    </aside>
  )
}

function availableFileTabs(list: HTMLElement | null): HTMLButtonElement[] {
  return Array.from(
    list?.querySelectorAll<HTMLButtonElement>(
      '[role="tab"]:not([inert]):not([aria-hidden="true"])'
    ) ?? []
  )
}
