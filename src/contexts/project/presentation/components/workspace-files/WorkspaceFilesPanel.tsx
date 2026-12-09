import {
  useCallback,
  useId,
  useLayoutEffect,
  useImperativeHandle,
  useSyncExternalStore,
  type Ref,
  useRef,
  useState,
  type KeyboardEvent
} from 'react'
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight'
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText'
import { FilesIcon } from '@phosphor-icons/react/dist/csr/Files'
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import { SidebarSimpleIcon } from '@phosphor-icons/react/dist/csr/SidebarSimple'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import { RightPanelResizeHandle } from '../../../../../presentation/shared/components/RightPanelResizeHandle'
import type { WorkspaceFileScope, WorkspaceFilesApi } from '../../../application/dto/WorkspaceFiles'
import { WorkspaceFileTree } from './WorkspaceFileTree'
import { openWorkspaceFileDocument, type WorkspaceFileDocument } from './WorkspaceFileDocument'
import { WorkspaceFileContent } from './WorkspaceFileContent'
import { workspaceFileLanguage } from './workspaceFileLanguage'
import { WorkspaceFileIcon, WorkspaceFileIconSprite } from './WorkspaceFileIcon'
import { WorkspaceFileUpdateListeners, useWorkspaceFileUpdates } from './useWorkspaceFileUpdates'
import type { WorkspaceFilesSize } from './useWorkspaceFilesSize'

const minFileTreeWidth = 200
const maxFileTreeRatio = 0.6

export interface WorkspaceFileTabs {
  readonly paths: readonly string[]
  readonly active: string | null
  readonly sourceModes: { readonly markdown: boolean; readonly svg: boolean }
}

export interface WorkspaceFilesPanelLayout {
  readonly element: HTMLElement
  readonly width: number
}

export function WorkspaceFilesPanel({
  api,
  scope,
  initialTabs,
  onTabsChange,
  size: { panel: panelSize, tree: treeSize },
  workspaceName,
  onPanelLayoutChange,
  onClose,
  ref
}: {
  readonly ref?: Ref<{ close: () => void }>
  readonly api: WorkspaceFilesApi
  readonly scope: WorkspaceFileScope
  readonly initialTabs?: WorkspaceFileTabs
  readonly onTabsChange?: (tabs: WorkspaceFileTabs) => void
  readonly size: WorkspaceFilesSize
  readonly workspaceName: string
  readonly onPanelLayoutChange?: (layout: WorkspaceFilesPanelLayout | null) => void
  readonly onClose: () => void
}) {
  const { t } = useI18n()
  const updates = useWorkspaceFileUpdates(api, scope)
  const [tabs, setTabs] = useState<readonly string[]>(initialTabs?.paths ?? [])
  const [active, setActive] = useState<string | null>(initialTabs?.active ?? null)
  const [sourceModes, setSourceModes] = useState(
    initialTabs?.sourceModes ?? { markdown: false, svg: false }
  )
  const [documents] = useState(
    () => new Map(tabs.map((path) => [path, openWorkspaceFileDocument(api, { ...scope, path })]))
  )
  useLayoutEffect(
    () => () => {
      for (const doc of documents.values()) doc.suspend()
    },
    [documents]
  )
  useLayoutEffect(() => {
    onTabsChange?.({ paths: tabs, active, sourceModes })
  }, [tabs, active, sourceModes, onTabsChange])
  const documentFormat =
    active && workspaceFileLanguage(active) === 'markdown'
      ? 'markdown'
      : active && /\.svg$/i.test(active)
        ? 'svg'
        : undefined
  const [query, setQuery] = useState('')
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
  const tabList = useRef<HTMLDivElement>(null)
  const [tabStop, setTabStop] = useState(active)
  const id = useId()
  const activeIndex = active ? tabs.indexOf(active) : -1
  const segments = active?.split('/') ?? []
  const showTree = !active || (treeOpen ?? !compact)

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
      const target = showTree ? filter.current : preview.current
      target?.focus({ preventScroll: true })
    }
    restoreTreeFocus.current = false
  }, [compact, showTree])

  useLayoutEffect(() => {
    const focused = document.activeElement
    if (focused === document.body || focused?.matches('.workspace-files-trigger')) {
      const target = preview.current ?? filter.current
      target?.focus({ preventScroll: true })
    }
  }, [])

  useLayoutEffect(() => {
    const focused = document.activeElement
    if (!active && (focused === document.body || panel.current?.contains(focused))) {
      filter.current?.focus({ preventScroll: true })
    } else if (focusPreview.current && !showTree) {
      preview.current?.focus({ preventScroll: true })
    }
    focusPreview.current = false
  }, [active, showTree])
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
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [active])
  useLayoutEffect(() => {
    const list = tabList.current
    if (!list) return
    const update = () => {
      const available = availableFileTabs(list)
      const entry = available.find((tab) => tab.title === active) ?? available[0]
      setTabStop(entry?.title ?? null)
    }
    update()
    const isolation = new MutationObserver(update)
    isolation.observe(list, { subtree: true, attributeFilter: ['inert', 'aria-hidden'] })
    return () => isolation.disconnect()
  }, [active, tabs])

  const select = useCallback(
    (path: string) => {
      if (!documents.has(path))
        documents.set(path, openWorkspaceFileDocument(api, { ...scope, path }))
      focusPreview.current = compactLayout.current
      setTabs((current) => (current.includes(path) ? current : [...current, path]))
      setActive(path)
      setTreeOpen(null)
    },
    [api, scope, documents]
  )

  function activateTab(path: string) {
    setActive(path)
    if (compact) setTreeOpen(false)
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
        if (failed) activateTab(failed)
        else closePanel()
      }
    )
  }

  useImperativeHandle(ref, () => ({ close: closePanel }))

  function closeTab(path: string) {
    const model = documents.get(path)
    if (model?.pending) {
      void model.finish().then((saved) => {
        if (!panel.current || documents.get(path) !== model) return
        if (saved) removeTab(path)
        else activateTab(path)
      })
    } else removeTab(path)
  }

  function removeTab(path: string) {
    documents.delete(path)
    setTabs((current) => current.filter((item) => item !== path))
    const remaining = Array.from(documents.keys())
    const next = remaining[Math.min(tabs.indexOf(path), remaining.length - 1)] ?? null
    const available = availableFileTabs(tabList.current).filter((tab) => tab.title !== path)
    const replacement = available.find((tab) => tab.title === next) ?? available[0]
    setActive((current) => (current === path ? (replacement?.title ?? next) : current))
    if (!remaining.length) setTreeOpen(true)
    const focus = available.find((tab) => tab.title === active) ?? replacement ?? filter.current
    focus?.focus()
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, path: string) {
    if (event.key === 'Delete') {
      event.preventDefault()
      closeTab(path)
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
    activateTab(available[next].title)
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
          active &&
          (event.metaKey || event.ctrlKey) &&
          !event.shiftKey &&
          !event.altKey &&
          event.key.toLowerCase() === 's'
        ) {
          event.preventDefault()
          event.stopPropagation()
          void documents.get(active)?.save()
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
          <div
            className="workspace-files__tabs"
            ref={tabList}
            role="tablist"
            aria-label={t('workspaceFiles.tabs')}
          >
            {tabs.map((path, index) => (
              <div key={path} className="workspace-files__tab" data-active={active === path}>
                <button
                  role="tab"
                  type="button"
                  title={path}
                  aria-label={path}
                  id={id + '-tab-' + index}
                  aria-selected={active === path}
                  tabIndex={tabStop === path ? 0 : -1}
                  aria-controls={active === path ? id + '-preview' : undefined}
                  onClick={() => activateTab(path)}
                  onKeyDown={(event) => handleTabKey(event, path)}
                >
                  <WorkspaceFileIcon path={path} />
                  <FileSaveIndicator model={documents.get(path)!} />
                  <span>{path.split('/').at(-1)}</span>
                </button>
                <button
                  className="workspace-files__close-tab"
                  type="button"
                  aria-label={t('workspaceFiles.closeTab', { path })}
                  onClick={() => closeTab(path)}
                >
                  <XIcon size={12} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <h2>
            <FilesIcon size={17} aria-hidden="true" />
            {t('workspaceFiles.title')}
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
          {active && (
            <>
              <CaretRightIcon size={11} aria-hidden="true" />
              <strong>{segments.at(-1)}</strong>
            </>
          )}
        </div>
        {active && (
          <button
            className="icon-button icon-button--small"
            type="button"
            title={t('workspaceFiles.list')}
            aria-label={t('workspaceFiles.list')}
            aria-controls={id + '-tree'}
            aria-pressed={showTree}
            onClick={() => setTreeOpen(!showTree)}
          >
            <SidebarSimpleIcon size={17} mirrored />
          </button>
        )}
      </div>
      <WorkspaceFileUpdateListeners.Provider value={updates}>
        <div className="workspace-files__body" data-compact={compact}>
          {active ? (
            <section
              key={active}
              ref={preview}
              hidden={compact && showTree}
              className="workspace-files__preview"
              role="tabpanel"
              id={id + '-preview'}
              aria-labelledby={id + '-tab-' + activeIndex}
              tabIndex={0}
            >
              <WorkspaceFileContent
                model={documents.get(active)!}
                path={active}
                api={api}
                documentFormat={documentFormat}
                showSource={documentFormat ? sourceModes[documentFormat] : true}
                onSourceChange={(source) => {
                  if (documentFormat)
                    setSourceModes((current) => ({ ...current, [documentFormat]: source }))
                }}
                onOpenFile={select}
              />
            </section>
          ) : (
            <div hidden={compact} className="workspace-files__empty">
              <FileTextIcon size={32} weight="light" aria-hidden="true" />
              {t('workspaceFiles.select')}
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
            <WorkspaceFileTree
              api={api}
              scope={scope}
              query={query.trim()}
              selected={active}
              onSelect={select}
            />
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
