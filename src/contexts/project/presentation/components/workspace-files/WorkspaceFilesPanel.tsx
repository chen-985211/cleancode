import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowClockwise'
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight'
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText'
import { FilesIcon } from '@phosphor-icons/react/dist/csr/Files'
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import { SidebarSimpleIcon } from '@phosphor-icons/react/dist/csr/SidebarSimple'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import type { WorkspaceFileScope, WorkspaceFilesApi } from '../../../application/dto/WorkspaceFiles'
import { WorkspaceFileTree } from './WorkspaceFileTree'
import { WorkspaceFileContent } from './WorkspaceFileContent'
import { WorkspaceFileIcon, WorkspaceFileIconSprite } from './WorkspaceFileIcon'

export function WorkspaceFilesPanel({
  api,
  scope,
  workspaceName,
  onClose
}: {
  readonly api: WorkspaceFilesApi
  readonly scope: WorkspaceFileScope
  readonly workspaceName: string
  readonly onClose: () => void
}) {
  const { t } = useI18n()
  const [tabs, setTabs] = useState<string[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [treeOpen, setTreeOpen] = useState<boolean | null>(null)
  const [compact, setCompact] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const preview = useRef<HTMLElement>(null)
  const focusPreview = useRef(false)
  const [revision, setRevision] = useState(0)
  const filter = useRef<HTMLInputElement>(null)
  const tabList = useRef<HTMLDivElement>(null)
  const id = useId()
  const activeIndex = active ? tabs.indexOf(active) : -1
  const segments = active?.split('/') ?? []
  const showTree = !active || (treeOpen ?? !compact)

  useLayoutEffect(() => {
    const focused = document.activeElement
    if (
      !active &&
      (focused === document.body ||
        focused?.closest('.workspace-files-trigger, .workspace-files-panel'))
    ) {
      filter.current?.focus({ preventScroll: true })
    }
    if (focusPreview.current && !showTree) preview.current?.focus({ preventScroll: true })
    focusPreview.current = false
  }, [active, showTree])
  useLayoutEffect(() => {
    const element = panel.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      if (element.clientWidth > 0) setCompact(element.clientWidth <= 480)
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

  function select(path: string) {
    focusPreview.current = compact
    setTabs((current) => (current.includes(path) ? current : [...current, path]))
    setActive(path)
    setTreeOpen(null)
  }

  function activateTab(path: string) {
    setActive(path)
    if (compact) setTreeOpen(false)
  }

  function focusTab(path: string | null) {
    const button = Array.from(
      tabList.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []
    ).find((tab) => tab.title === path)
    if (button) button.focus()
    else filter.current?.focus()
  }

  function closeTab(path: string) {
    const remaining = tabs.filter((item) => item !== path)
    const next =
      active === path
        ? (remaining[Math.min(tabs.indexOf(path), remaining.length - 1)] ?? null)
        : active
    setTabs(remaining)
    setActive(next)
    if (next === null) setTreeOpen(true)
    focusTab(next)
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'Delete') {
      event.preventDefault()
      closeTab(tabs[index])
      return
    }
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    activateTab(tabs[next])
    focusTab(tabs[next])
  }

  return (
    <aside
      ref={panel}
      className="workspace-files-panel"
      id="workspace-files-panel"
      aria-label={t('workspaceFiles.title')}
      data-shortcut-capture=""
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
    >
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
                  tabIndex={active === path ? 0 : -1}
                  aria-controls={active === path ? id + '-preview' : undefined}
                  onClick={() => activateTab(path)}
                  onKeyDown={(event) => handleTabKey(event, index)}
                >
                  <WorkspaceFileIcon path={path} />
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
          onClick={onClose}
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
        <button
          className="icon-button icon-button--small"
          type="button"
          title={t('workspaceFiles.refresh')}
          aria-label={t('workspaceFiles.refresh')}
          onClick={() => setRevision((current) => current + 1)}
        >
          <ArrowClockwiseIcon size={15} />
        </button>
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
            <WorkspaceFileContent key={revision} api={api} scope={scope} path={active} />
          </section>
        ) : (
          <div hidden={compact} className="workspace-files__empty">
            <FileTextIcon size={32} weight="light" aria-hidden="true" />
            {t('workspaceFiles.select')}
          </div>
        )}
        <div className="workspace-files__browser" id={id + '-tree'} hidden={!showTree}>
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
            key={revision}
            api={api}
            scope={scope}
            query={query.trim()}
            selected={active}
            onSelect={select}
          />
        </div>
      </div>
    </aside>
  )
}
