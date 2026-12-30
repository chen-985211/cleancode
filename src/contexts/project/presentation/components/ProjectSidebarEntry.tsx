import { spring } from 'motion'
import { animate } from 'motion/mini'
import {
  memo,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
  type PointerEvent
} from 'react'

import { useI18n } from '../../../../presentation/i18n/useI18n'
import { usePrefersReducedMotion } from '../../../../presentation/shared/hooks/usePrefersReducedMotion'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import type { ProjectWorkbenchViewModel } from '../view-models/ProjectWorkbenchViewModel'
import { useSidebarPopup } from '../view-models/useSidebarPopoverPosition'
import { useBranchWorkspaceForm } from '../view-models/useBranchWorkspaceForm'
import { ProjectSidebarIcon } from './ProjectSidebarIcon'
import { BranchWorkspaceForm } from './BranchWorkspaceForm'
import { ProjectSidebarProjectRemovalPopover } from './ProjectSidebarProjectRemovalPopover'
import { ProjectCurrentMarker } from './ProjectCurrentMarker'
import { SidebarPopover, SidebarSearchResults } from './SidebarPopover'

interface TreeEntry {
  readonly expanded: boolean
  readonly canReorder: boolean
  readonly tooltip: string
  readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void
  readonly setExpanded: (value: boolean) => void
}

interface Picker<T extends ProjectWorkbenchViewModel> {
  readonly dropdown: boolean
  readonly pendingId?: string
  readonly onSelect: (item: T) => void
  readonly ordered: readonly T[]
  readonly recent: readonly string[]
}

interface ProjectEntryProps<T extends ProjectWorkbenchViewModel> {
  readonly workbench: T
  readonly current: boolean
  readonly pinned: readonly string[]
  readonly tree?: TreeEntry
  readonly picker?: Picker<T>
  readonly intentTarget?: Ref<(createWorkspace: boolean) => void>
  readonly onTogglePin: () => void
  readonly onCreate: (branch: string, base: string) => void | Promise<boolean>
  readonly onRemove: () => void
}

// The picker follows the latest click. The workspace tree and saved history
// still follow the workbench, so a failure only has to clear this request.
function ProjectPickerContent<T extends ProjectWorkbenchViewModel>({
  active,
  entryProps,
  onSelect,
  ...picker
}: Pick<Picker<T>, 'dropdown' | 'ordered' | 'recent'> & {
  active: T
  entryProps: (item: T) => ProjectEntryProps<T>
  onSelect: (item: T) => void | Promise<void>
}) {
  const [pending, setPending] = useState<{ id: string } | null>(null)
  const selected =
    (pending && picker.ordered.find((item) => item.project.id === pending.id)) ?? active
  const visible = picker.dropdown ? [selected] : picker.ordered
  const select = (item: T) => {
    const selection = onSelect(item)
    if (!selection) return
    const request = { id: item.project.id }
    setPending(request)
    const settle = () => setPending((current) => (current === request ? null : current))
    void selection.then(settle, settle)
  }
  return (
    <>
      {visible.map((item) => (
        <ProjectSidebarEntry
          key={picker.dropdown ? active.project.id : item.project.id}
          {...entryProps(item)}
          current={item.project.id === selected.project.id}
          picker={{ ...picker, pendingId: pending?.id, onSelect: select }}
        />
      ))}
      {!picker.dropdown && <ProjectTabSelection targetId={selected.project.id} />}
    </>
  )
}

export const ProjectPicker = memo(ProjectPickerContent) as typeof ProjectPickerContent

function ProjectTabSelection({ targetId }: { targetId: string }) {
  const marker = useRef<HTMLSpanElement>(null)
  const previous = useRef<HTMLElement | null>(null)
  const animation = useRef<ReturnType<typeof animate> | null>(null)
  const reduced = usePrefersReducedMotion()

  useLayoutEffect(() => {
    const element = marker.current
    if (!element?.parentElement) return
    const tab = element.parentElement.querySelector<HTMLElement>(
      '.project-switch__tab[data-current]'
    )
    if (!tab) return

    // The anchor follows wrapping and scrolling. On a new selection, sample the
    // current visual position before cancelling any unfinished trip.
    const move = !reduced && previous.current?.isConnected && typeof element.animate === 'function'
    const from = move && element.getBoundingClientRect()
    const to = move && tab.getBoundingClientRect()
    animation.current?.cancel()
    animation.current = null
    previous.current = tab
    element.style.positionAnchor = tab.style.anchorName
    if (!from || !to || !from.width || !from.height || !to.width || !to.height) return

    const shift = `translate(${from.x - to.x}px, ${from.y - to.y}px)`
    const size = `scale(${from.width / to.width}, ${from.height / to.height})`
    animation.current = animate(
      element,
      { transform: [`${shift} ${size}`, 'none'] },
      { type: spring, duration: 0.35, bounce: 0 }
    )
  }, [targetId, reduced])

  useLayoutEffect(() => () => animation.current?.cancel(), [])
  return <span ref={marker} className="project-switch__selection" aria-hidden="true" />
}

export function ProjectSidebarEntry<T extends ProjectWorkbenchViewModel>({
  workbench,
  current,
  pinned,
  tree,
  picker,
  intentTarget,
  onTogglePin,
  onCreate,
  onRemove
}: ProjectEntryProps<T>) {
  const { t } = useI18n()
  const { id, name, directory } = workbench.project
  const isPinned = pinned.includes(id)
  const { popup, point, setPopup } = useSidebarPopup<'actions' | 'context' | 'remove' | 'picker'>()
  const [search, setSearch] = useState('')
  const anchor = useRef<HTMLButtonElement>(null)
  const actions = useRef<HTMLButtonElement>(null)
  const form = useBranchWorkspaceForm(directory, onCreate)
  const { open: openForm, triggerRef } = form
  const anchorName = '--sidebar-project-' + useId().replaceAll(':', '')
  const label = t('sidebar.projectMenu', { projectName: name })
  const foldLabel = t(tree?.expanded ? 'sidebar.collapseProject' : 'sidebar.expandProject', {
    projectName: name
  })
  const opensPicker = picker && current
  const pickerLabel = picker?.dropdown
    ? t('sidebar.switchProject') + ' · ' + name
    : name + ' · ' + t('sidebar.switchProject')
  const pin = isPinned ? (
    <ProjectSidebarIcon name="pinned" className="sidebar-pin" size={12} />
  ) : null
  const trigger = tree ? anchor : triggerRef
  const close = () => setPopup(null)
  const actionsOpen = popup === 'actions' || popup === 'context'
  const expand = (value: boolean) => {
    if (!value) form.close()
    tree?.setExpanded(value)
  }

  useImperativeHandle(intentTarget, () => (createWorkspace) => {
    close()
    expand(true)
    trigger.current?.scrollIntoView?.({ block: 'nearest' })
    if (createWorkspace) openForm()
  })

  return (
    <div
      className={
        tree
          ? 'project-card__header'
          : picker?.dropdown
            ? 'project-switch__dropdown'
            : 'project-switch__tab'
      }
      data-current={current || undefined}
      data-project-entry={id}
      style={tree ? undefined : { anchorName }}
      onContextMenu={(event) => {
        if (!event.currentTarget.contains(event.target as Node) || form.isOpen) return
        event.preventDefault()
        setPopup('context', event)
      }}
    >
      {tree && (
        <TooltipLabel content={foldLabel}>
          <button
            type="button"
            className="project-card__fold"
            aria-expanded={tree.expanded}
            aria-controls={'project-' + id + '-workspaces'}
            aria-label={foldLabel}
            onClick={() => expand(!tree.expanded)}
          >
            <ProjectCurrentMarker current={current} expanded={tree.expanded} />
          </button>
        </TooltipLabel>
      )}
      <TooltipLabel content={tree ? name : current ? pickerLabel : name}>
        <button
          type="button"
          ref={trigger}
          className={
            tree
              ? 'project-card__select' + (tree.canReorder ? ' project-card__select--draggable' : '')
              : 'project-switch__button'
          }
          aria-label={picker && current ? pickerLabel : name}
          aria-description={isPinned ? t('sidebar.pinned') : undefined}
          aria-pressed={picker && !picker.dropdown ? current : undefined}
          aria-busy={
            (picker?.dropdown ? Boolean(picker.pendingId) : picker?.pendingId === id) || undefined
          }
          aria-haspopup={opensPicker ? 'dialog' : undefined}
          aria-controls={tree ? 'project-' + id + '-workspaces' : undefined}
          aria-expanded={tree ? tree.expanded : opensPicker ? popup === 'picker' : undefined}
          aria-keyshortcuts={tree ? 'Shift+F10 ArrowLeft ArrowRight' : 'Shift+F10'}
          onPointerDown={tree?.onPointerDown}
          onClick={(event) => {
            if (popup) {
              close()
              return
            }
            if (tree) expand(!tree.expanded)
            else if (form.isOpen) form.dismiss()
            else if (opensPicker) {
              // The previous search may still be mounted during its exit transition.
              setSearch('')
              setPopup('picker', event)
            } else picker?.onSelect(workbench)
          }}
          onKeyDown={(event) => {
            if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
              event.preventDefault()
              setPopup('context')
            } else if (tree && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
              event.preventDefault()
              expand(event.key === 'ArrowRight')
            }
          }}
        >
          {!tree && pin}
          {tree || picker?.dropdown ? (
            <span className="project-card__name sidebar-row-title">
              <span>{name}</span>
            </span>
          ) : (
            <span className="project-switch__name">{name}</span>
          )}
          {tree && pin}
          {picker?.dropdown && <ProjectSidebarIcon name="down" size={13} />}
        </button>
      </TooltipLabel>
      {tree && (
        <>
          <TooltipLabel content={current ? tree.tooltip : t('sidebar.newBranchWorkspace')}>
            <button
              className="project-card__branch icon-button"
              type="button"
              aria-controls={id + '-branch-workspace-form'}
              aria-expanded={form.isOpen}
              aria-label={t('sidebar.newBranchWorkspace')}
              disabled={form.isSubmitting}
              ref={triggerRef}
              onClick={form.toggle}
            >
              <ProjectSidebarIcon name="newWorkspace" />
            </button>
          </TooltipLabel>
          <TooltipLabel content={label}>
            <button
              type="button"
              ref={actions}
              className="project-card__actions icon-button"
              aria-label={label}
              aria-expanded={actionsOpen}
              aria-haspopup="menu"
              onClick={(event) => (actionsOpen ? close() : setPopup('actions', event))}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  setPopup('actions')
                }
              }}
            >
              <ProjectSidebarIcon name="more" />
            </button>
          </TooltipLabel>
        </>
      )}
      {picker && current && (
        <SidebarPopover
          anchor={trigger}
          point={point}
          open={popup === 'picker'}
          label={t('sidebar.switchProject')}
          searchable
          onClose={close}
        >
          <ProjectChoices
            {...picker}
            pinned={pinned}
            current={id}
            search={search}
            onSearch={setSearch}
            onSelect={(item) => {
              close()
              trigger.current?.focus({ preventScroll: true })
              if (item.project.id !== id || picker.pendingId) picker.onSelect(item)
            }}
          />
        </SidebarPopover>
      )}
      <SidebarPopover
        anchor={popup === 'actions' ? actions : trigger}
        align={popup === 'actions' ? 'end' : 'start'}
        point={point}
        open={actionsOpen}
        label={label}
        onClose={close}
      >
        <span className="sidebar-popover__label truncate">{name}</span>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            close()
            form.open()
          }}
        >
          <ProjectSidebarIcon name="newWorkspace" />
          {t('sidebar.createWorkspace')}
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            close()
            onTogglePin()
            trigger.current?.focus({ preventScroll: true })
          }}
        >
          <ProjectSidebarIcon name={isPinned ? 'pinned' : 'pin'} />
          {isPinned ? t('sidebar.unpin') : t('sidebar.pin')}
        </button>
        <button type="button" role="menuitem" onClick={() => setPopup('remove')}>
          <ProjectSidebarIcon name="remove" />
          {t('sidebar.removeProjectFromList')}
        </button>
      </SidebarPopover>
      <BranchWorkspaceForm
        id={id + '-branch-workspace-form'}
        projectName={name}
        form={form}
        anchorName={tree ? undefined : anchorName}
        anchorSide="bottom"
      />
      <ProjectSidebarProjectRemovalPopover
        open={popup === 'remove'}
        projectName={name}
        triggerRef={tree ? actions : trigger}
        onCancel={close}
        onConfirm={() => {
          close()
          onRemove()
        }}
      />
    </div>
  )
}

function ProjectChoices<T extends ProjectWorkbenchViewModel>({
  current,
  ordered,
  pinned,
  recent,
  search,
  onSearch,
  onSelect
}: Picker<T> & {
  current: string
  pinned: readonly string[]
  search: string
  onSearch: (value: string) => void
}) {
  const { t } = useI18n()
  const query = search.trim().toLocaleLowerCase()
  const matching = query
    ? ordered.filter((item) => item.project.name.toLocaleLowerCase().includes(query))
    : []
  const group = (items: readonly T[], title?: string) =>
    items.length ? (
      <>
        {title && <div className="sidebar-popover__label">{title}</div>}
        {items.map((item) => (
          <button
            type="button"
            key={item.project.id}
            onClick={() => onSelect(item)}
            aria-current={item.project.id === current}
          >
            <ProjectSidebarIcon
              name={item.project.id === current ? 'folderOpen' : 'folder'}
              size={15}
            />
            <span className="project-card__name truncate">{item.project.name}</span>
            {query && pinned.includes(item.project.id) && (
              <ProjectSidebarIcon name="pinned" size={12} className="sidebar-pin" />
            )}
            {item.project.id === current && <ProjectSidebarIcon name="check" size={16} />}
          </button>
        ))}
      </>
    ) : null
  const unpinned = ordered.filter((item) => !pinned.includes(item.project.id))
  return (
    <SidebarSearchResults label={t('sidebar.searchProjects')} query={search} onSearch={onSearch}>
      {query ? (
        (group(matching) ?? <span role="status">{t('sidebar.noMatches')}</span>)
      ) : (
        <>
          {group(
            ordered.filter((item) => pinned.includes(item.project.id)),
            t('sidebar.pinned')
          )}
          {group(
            unpinned
              .filter((item) => recent.includes(item.project.id))
              .sort((a, b) => recent.indexOf(a.project.id) - recent.indexOf(b.project.id)),
            t('sidebar.recent')
          )}
          {group(
            unpinned.filter((item) => !recent.includes(item.project.id)),
            t('sidebar.otherProjects')
          )}
        </>
      )}
    </SidebarSearchResults>
  )
}
