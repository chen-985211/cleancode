import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent
} from 'react'

import type {
  BlockTemplateScope,
  BlockTemplateSnapshot
} from '../../application/dto/BlockTemplateSnapshot'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { OverlaySurfaceMotion } from '../../../../presentation/shared/components/SurfaceMotion'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import { WorkbenchIcon } from '../../../../presentation/shared/components/WorkbenchIcons'
import { useInterruptibleSurfaceFocusRestore } from '../../../../presentation/shared/hooks/useInterruptibleSurfaceFocusRestore'
import { useSelectionIndicatorMotion } from '../../../../presentation/shared/hooks/useSelectionMotion'
import { useToolbarUtilityButtonMotion } from '../../../../presentation/shared/hooks/useToolbarUtilityButtonMotion'
import type { BlockTemplateLibraryActions } from '../view-models/BlockTemplatePresentationActions'
import { BlockTemplateMenu } from './BlockTemplateMenu'

type LibraryScopeKind = BlockTemplateScope['type']
type RowAction = 'edit' | 'delete'

export function BlockTemplateLibraryRoot({
  actions,
  currentProjectId,
  onBeginPlacement
}: {
  readonly actions: BlockTemplateLibraryActions | null
  readonly currentProjectId: string | null
  readonly onBeginPlacement: (template: BlockTemplateSnapshot, runAfterPlacement: boolean) => void
}) {
  const { t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const [scopeKind, setScopeKind] = useState<LibraryScopeKind>('project')
  const [templates, setTemplates] = useState<readonly BlockTemplateSnapshot[] | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [activeRow, setActiveRow] = useState<{ id: string; action: RowAction } | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [loadRevision, setLoadRevision] = useState(0)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const triggerMotionProps = useToolbarUtilityButtonMotion(triggerRef)
  const [scopeSelectionContainerRef, scopeSelectionIndicatorRef] =
    useSelectionIndicatorMotion(scopeKind)
  const { beginFocusRestore, cancelFocusRestore, completeFocusRestore } =
    useInterruptibleSurfaceFocusRestore(dialogRef, triggerRef)
  const closeLibrary = useCallback((): void => {
    beginFocusRestore()
    setIsOpen(false)
    setActiveRow(null)
    setSearchQuery('')
  }, [beginFocusRestore])
  const scope = useMemo(
    () => resolveScope(scopeKind, currentProjectId),
    [currentProjectId, scopeKind]
  )
  const listTemplates = actions?.listTemplates

  useEffect(() => {
    if (!isOpen) return undefined

    searchRef.current?.focus()
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) closeLibrary()
    }
    document.addEventListener('keydown', closeOnEscape)

    return () => {
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [closeLibrary, isOpen])

  useEffect(() => {
    if (!isOpen || !scope || !listTemplates) return undefined

    let active = true
    void listTemplates({ scope })
      .then((result) => {
        if (active) setTemplates(result)
      })
      .catch(() => {
        if (active) setErrorMessage(t('templates.loadFailed'))
      })

    return () => {
      active = false
    }
  }, [isOpen, listTemplates, loadRevision, scope, t])

  const visibleTemplates = useMemo(() => {
    if (!templates) return []
    const normalizedQuery = searchQuery.trim().toLocaleLowerCase()
    if (!normalizedQuery) return templates
    return templates.filter((template) =>
      `${template.name}\n${template.description}`.toLocaleLowerCase().includes(normalizedQuery)
    )
  }, [searchQuery, templates])

  useLayoutEffect(() => {
    // A move, deletion or rename can remove the row that held keyboard focus.
    if (isOpen && document.activeElement === document.body) searchRef.current?.focus()
  }, [isOpen, visibleTemplates])

  function selectScope(next: LibraryScopeKind) {
    if (next === scopeKind) return
    setActiveRow(null)
    setErrorMessage(null)
    setTemplates(null)
    setScopeKind(next)
  }

  function navigateScopes(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!currentProjectId) return
    let next: LibraryScopeKind
    if (event.key === 'Home') next = 'project'
    else if (event.key === 'End') next = 'global'
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      next = scopeKind === 'project' ? 'global' : 'project'
    } else return
    event.preventDefault()
    selectScope(next)
    event.currentTarget.querySelector<HTMLButtonElement>(`#block-template-tab-${next}`)?.focus()
  }

  return (
    <>
      <TooltipLabel content={t('templates.title')} side="bottom">
        <button
          ref={triggerRef}
          className="block-template-library-trigger toolbar-utility-button"
          type="button"
          aria-label={t('templates.title')}
          aria-controls="block-template-library-dialog"
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          disabled={!actions}
          {...triggerMotionProps}
          onClick={() => {
            cancelFocusRestore()
            setErrorMessage(null)
            setTemplates(null)
            setScopeKind(currentProjectId ? 'project' : 'global')
            setIsOpen(true)
          }}
        >
          <WorkbenchIcon role="favorite" size={18} />
        </button>
      </TooltipLabel>
      <OverlaySurfaceMotion
        ref={dialogRef}
        open={isOpen}
        springPreset="drawer-right"
        onExitComplete={completeFocusRestore}
        id="block-template-library-dialog"
        className="block-template-library-backdrop overlay-surface-motion overlay-surface-motion--drawer-right"
        role="dialog"
        aria-modal="true"
        aria-labelledby="block-template-library-title"
        onMouseDown={closeFromBackdrop}
        onKeyDown={keepFocusInLibrary}
      >
        <aside className="block-template-library-drawer overlay-surface-motion__content">
          <header className="block-template-library-header">
            <div className="block-template-library-title">
              <WorkbenchIcon role="favorite" size={17} />
              <h2 id="block-template-library-title">{t('templates.title')}</h2>
              {templates && (
                <span
                  role="status"
                  aria-label={t('templates.count', { count: visibleTemplates.length })}
                >
                  {visibleTemplates.length}
                </span>
              )}
            </div>
            <div
              ref={scopeSelectionContainerRef}
              className="block-template-library-tabs"
              role="tablist"
              aria-label={t('templates.scope')}
              onKeyDown={navigateScopes}
            >
              <span
                ref={scopeSelectionIndicatorRef}
                className="selection-motion-indicator block-template-library-tabs__selection"
                data-selection-motion-target={scopeKind}
                aria-hidden="true"
              />
              {(['project', 'global'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  id={`block-template-tab-${kind}`}
                  data-selection-motion-option={kind}
                  role="tab"
                  aria-label={t(`templates.scope.${kind}`)}
                  aria-controls="block-template-panel"
                  aria-selected={scopeKind === kind}
                  tabIndex={scopeKind === kind ? 0 : -1}
                  disabled={kind === 'project' && !currentProjectId}
                  onClick={() => selectScope(kind)}
                >
                  {t(kind === 'project' ? 'templates.projectTab' : 'templates.scope.global')}
                </button>
              ))}
            </div>
            <TooltipLabel content={t('templates.close')} side="left">
              <button
                className="block-template-library-close"
                type="button"
                aria-label={t('templates.close')}
                onClick={closeLibrary}
              >
                <WorkbenchIcon role="close" size={16} />
              </button>
            </TooltipLabel>
            <div className="block-template-library-search">
              <MagnifyingGlassIcon size={16} aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                value={searchQuery}
                aria-label={t('templates.search')}
                placeholder={t('templates.search')}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
              {searchQuery && (
                <TooltipLabel content={t('templates.clearSearch')}>
                  <button
                    className="block-template-button"
                    type="button"
                    aria-label={t('templates.clearSearch')}
                    onClick={() => {
                      setSearchQuery('')
                      searchRef.current?.focus()
                    }}
                  >
                    <WorkbenchIcon role="close" size={13} />
                  </button>
                </TooltipLabel>
              )}
            </div>
          </header>
          <div
            id="block-template-panel"
            className="block-template-library-list"
            role="tabpanel"
            tabIndex={-1}
            aria-labelledby={`block-template-tab-${scopeKind}`}
          >
            {errorMessage ? (
              <div className="block-template-library-error" role="alert">
                <WorkbenchIcon role="error" size={16} />
                <span>{errorMessage}</span>
                <button
                  className="block-template-button"
                  type="button"
                  onClick={() => {
                    setErrorMessage(null)
                    searchRef.current?.focus()
                    setLoadRevision((revision) => revision + 1)
                  }}
                >
                  {t('templates.retry')}
                </button>
              </div>
            ) : null}
            {!errorMessage && !templates && (
              <p className="block-template-library-empty" role="status">
                {t('templates.loading')}
              </p>
            )}
            {!errorMessage && templates && visibleTemplates.length === 0 ? (
              <div className="block-template-library-empty">
                {searchQuery.trim() ? (
                  <>
                    <MagnifyingGlassIcon size={26} aria-hidden="true" />
                    <strong>{t('templates.searchEmpty')}</strong>
                  </>
                ) : (
                  <>
                    <WorkbenchIcon role="favorite" size={26} />
                    <strong>{t('templates.empty')}</strong>
                    <span>{t('templates.emptyHint')}</span>
                  </>
                )}
              </div>
            ) : null}
            {visibleTemplates.map((template) => (
              <TemplateLibraryItem
                key={template.id}
                template={template}
                currentProjectId={currentProjectId}
                action={activeRow?.id === template.id ? activeRow.action : null}
                onBeginPlacement={(runAfterPlacement) => {
                  onBeginPlacement(template, runAfterPlacement)
                  closeLibrary()
                }}
                onCancel={() => setActiveRow(null)}
                onDelete={() => void deleteTemplate(template)}
                onEdit={() => setActiveRow({ id: template.id, action: 'edit' })}
                onMove={() => void moveTemplate(template)}
                onRequestDelete={() => setActiveRow({ id: template.id, action: 'delete' })}
                onSave={(name, description) => void updateTemplate(template, name, description)}
              />
            ))}
          </div>
        </aside>
      </OverlaySurfaceMotion>
    </>
  )

  function closeFromBackdrop(event: MouseEvent<HTMLDivElement>): void {
    if (event.target === event.currentTarget) closeLibrary()
  }

  async function updateTemplate(
    template: BlockTemplateSnapshot,
    name: string,
    description: string
  ): Promise<void> {
    if (!actions) return
    try {
      const updated = await actions.updateTemplate({
        templateId: template.id,
        name,
        description
      })
      setTemplates(
        (items) => items?.map((item) => (item.id === updated.id ? updated : item)) ?? null
      )
      setActiveRow((row) => (row?.id === template.id ? null : row))
    } catch {
      setErrorMessage(t('templates.updateFailed'))
    }
  }

  async function moveTemplate(template: BlockTemplateSnapshot): Promise<void> {
    if (!actions) return
    const nextScope =
      template.scope.type === 'project'
        ? ({ type: 'global' } as const)
        : currentProjectId
          ? ({ type: 'project', projectId: currentProjectId } as const)
          : null
    if (!nextScope) return

    try {
      await actions.moveTemplate({
        templateId: template.id,
        scope: nextScope
      })
      setTemplates((items) => items?.filter((item) => item.id !== template.id) ?? null)
    } catch {
      setErrorMessage(t('templates.moveFailed'))
    }
  }

  async function deleteTemplate(template: BlockTemplateSnapshot): Promise<void> {
    if (!actions) return
    try {
      await actions.deleteTemplate({ templateId: template.id })
      setTemplates((items) => items?.filter((item) => item.id !== template.id) ?? null)
      setActiveRow((row) => (row?.id === template.id ? null : row))
    } catch {
      setErrorMessage(t('templates.deleteFailed'))
    }
  }
}

function TemplateLibraryItem({
  currentProjectId,
  action,
  onBeginPlacement,
  onCancel,
  onDelete,
  onEdit,
  onMove,
  onRequestDelete,
  onSave,
  template
}: {
  readonly currentProjectId: string | null
  readonly action: RowAction | null
  readonly onBeginPlacement: (runAfterPlacement: boolean) => void
  readonly onCancel: () => void
  readonly onDelete: () => void
  readonly onEdit: () => void
  readonly onMove: () => void
  readonly onRequestDelete: () => void
  readonly onSave: (name: string, description: string) => void
  readonly template: BlockTemplateSnapshot
}) {
  const { t } = useI18n()
  const rowRef = useRef<HTMLElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const wasActive = useRef(false)
  const active = action !== null
  const titleId = useId()

  useLayoutEffect(() => {
    if (active) rowRef.current?.scrollIntoView?.({ block: 'nearest' })
    else if (wasActive.current && document.activeElement === document.body) {
      moreRef.current?.focus({ preventScroll: true })
    }
    wasActive.current = active
  }, [active])

  return (
    <article
      ref={rowRef}
      className="block-template-row"
      aria-labelledby={action === 'edit' ? undefined : titleId}
      onKeyDown={(event) => {
        if (!active || event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.stopPropagation()
        onCancel()
      }}
    >
      {action === 'edit' ? (
        <TemplateEditor template={template} onSave={onSave} onCancel={onCancel} />
      ) : (
        <>
          <div className="block-template-icon">
            <WorkbenchIcon
              role={template.type === 'combination' ? 'terminal-group' : template.type}
              size={19}
            />
          </div>
          <div className="block-template-details">
            <h3 title={template.name} id={titleId}>
              {template.name}
            </h3>
            <div className="block-template-meta">
              <span>{t(`templates.type.${template.type}`)}</span>
              {template.nodes.length > 1 && (
                <span>{t('templates.terminalCount', { count: template.nodes.length })}</span>
              )}
            </div>
          </div>
          {template.description && (
            <p className="block-template-description" title={template.description}>
              {template.description}
            </p>
          )}
          {action === 'delete' ? (
            <div className="block-template-delete">
              <span>{t('templates.deleteQuestion')}</span>
              <div>
                <button
                  className="block-template-button"
                  autoFocus
                  type="button"
                  onClick={onCancel}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="block-template-button block-template-confirm"
                  onClick={onDelete}
                >
                  {t('templates.confirmDelete')}
                </button>
              </div>
            </div>
          ) : (
            <div className="block-template-actions">
              <button
                className="block-template-button"
                type="button"
                aria-label={t('templates.placeNamed', { name: template.name })}
                onClick={() => onBeginPlacement(false)}
              >
                {t('templates.place')}
              </button>
              <button
                type="button"
                className="block-template-button block-template-run"
                aria-label={t('templates.placeRunNamed', { name: template.name })}
                onClick={() => onBeginPlacement(true)}
              >
                <WorkbenchIcon role="launch" size={12} />
                {t('templates.placeAndRun')}
              </button>
              <BlockTemplateMenu
                currentProjectId={currentProjectId}
                template={template}
                triggerRef={moreRef}
                onEdit={onEdit}
                onMove={onMove}
                onRequestDelete={onRequestDelete}
              />
            </div>
          )}
        </>
      )}
    </article>
  )
}

function TemplateEditor({
  template,
  onCancel,
  onSave
}: {
  readonly template: BlockTemplateSnapshot
  readonly onCancel: () => void
  readonly onSave: (name: string, description: string) => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState(template.name)
  const [description, setDescription] = useState(template.description)

  return (
    <form
      className="block-template-edit"
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim()) onSave(name.trim(), description.trim())
      }}
    >
      <label>
        <span>{t('templates.name')}</span>
        <input
          autoFocus
          value={name}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label>
        <span>{t('templates.templateDescription')}</span>
        <textarea value={description} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <div>
        <button className="block-template-button" type="button" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button className="block-template-button" type="submit" disabled={!name.trim()}>
          {t('templates.saveChanges')}
        </button>
      </div>
    </form>
  )
}

function keepFocusInLibrary(event: ReactKeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'Tab') return
  const controls = event.currentTarget.querySelectorAll<HTMLElement>(
    'button:enabled:not([tabindex="-1"]), input:enabled, textarea:enabled'
  )
  const first = controls[0]
  const last = controls[controls.length - 1]
  if (document.activeElement === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const destination = event.shiftKey ? last : first
    destination?.focus()
  }
}

function resolveScope(
  scopeKind: LibraryScopeKind,
  currentProjectId: string | null
): BlockTemplateScope | null {
  if (scopeKind === 'global') return { type: 'global' }
  return currentProjectId ? { type: 'project', projectId: currentProjectId } : null
}
