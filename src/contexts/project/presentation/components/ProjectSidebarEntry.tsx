import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check'
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree'
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import { PlusSquareIcon } from '@phosphor-icons/react/dist/csr/PlusSquare'
import { PushPinIcon } from '@phosphor-icons/react/dist/csr/PushPin'
import { PushPinSlashIcon } from '@phosphor-icons/react/dist/csr/PushPinSlash'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { useId, useImperativeHandle, useRef, useState, type Ref, type PointerEvent } from 'react'

import { useI18n } from '../../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import type { ProjectWorkbenchViewModel } from '../view-models/ProjectWorkbenchViewModel'
import { useBranchWorkspaceForm } from '../view-models/useBranchWorkspaceForm'
import { BranchWorkspaceForm } from './BranchWorkspaceForm'
import { ProjectSidebarProjectRemovalPopover } from './ProjectSidebarProjectRemovalPopover'
import { ProjectCurrentMarker } from './ProjectCurrentMarker'
import { SidebarPopover } from './SidebarPopover'

interface TreeEntry {
  readonly expanded: boolean
  readonly canReorder: boolean
  readonly tooltip: string
  readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void
  readonly setExpanded: (value: boolean) => void
}

interface Picker<T extends ProjectWorkbenchViewModel> {
  readonly dropdown: boolean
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
  readonly onSelect: (item: T) => void
  readonly onTogglePin: () => void
  readonly onCreate: (branch: string, base: string) => void | Promise<boolean>
  readonly onRemove: () => void
}

export function ProjectSidebarEntry<T extends ProjectWorkbenchViewModel>({
  workbench,
  current,
  pinned,
  tree,
  picker,
  intentTarget,
  onSelect,
  onTogglePin,
  onCreate,
  onRemove
}: ProjectEntryProps<T>) {
  const { t } = useI18n()
  const { id, name, directory } = workbench.project
  const isPinned = pinned.includes(id)
  const [popup, setPopup] = useState<'actions' | 'remove' | 'picker' | null>(null)
  const anchor = useRef<HTMLButtonElement>(null)
  const actions = useRef<HTMLButtonElement>(null)
  const form = useBranchWorkspaceForm(directory, onCreate)
  const { open: openForm, triggerRef } = form
  const anchorName = '--sidebar-project-' + useId().replaceAll(':', '')
  const label = t('sidebar.projectMenu', { projectName: name })
  const foldLabel = t(tree?.expanded ? 'sidebar.collapseProject' : 'sidebar.expandProject', {
    projectName: name
  })
  const pickerLabel = picker?.dropdown
    ? t('sidebar.switchProject') + ' · ' + name
    : name + ' · ' + t('sidebar.switchProject')
  const pin = isPinned ? (
    <PushPinIcon weight="fill" className="sidebar-pin" size={12} aria-hidden="true" />
  ) : null
  const trigger = tree ? anchor : triggerRef
  const close = () => setPopup(null)
  const openActions = () => setPopup('actions')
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
        openActions()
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
          aria-haspopup={picker && current ? 'dialog' : undefined}
          aria-expanded={picker && current ? popup === 'picker' : undefined}
          aria-keyshortcuts={tree ? 'Shift+F10 ArrowLeft ArrowRight' : 'Shift+F10'}
          onPointerDown={tree?.onPointerDown}
          onClick={() => {
            if (popup) {
              close()
              return
            }
            if (form.isOpen) {
              form.dismiss()
              return
            }
            if (picker && current) setPopup('picker')
            else {
              expand(true)
              onSelect(workbench)
            }
          }}
          onKeyDown={(event) => {
            if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
              event.preventDefault()
              openActions()
            } else if (tree && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
              event.preventDefault()
              expand(event.key === 'ArrowRight')
            }
          }}
        >
          {!tree && pin}
          <span
            className={
              tree || picker?.dropdown ? 'project-card__name truncate' : 'project-switch__name'
            }
          >
            {name}
          </span>
          {tree && pin}
          {picker?.dropdown && <CaretDownIcon size={13} weight="bold" aria-hidden="true" />}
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
              <PlusSquareIcon size={16} aria-hidden="true" />
            </button>
          </TooltipLabel>
          <TooltipLabel content={label}>
            <button
              type="button"
              ref={actions}
              className="project-card__actions icon-button"
              aria-label={label}
              aria-expanded={popup === 'actions'}
              aria-haspopup="menu"
              onClick={() => (popup === 'actions' ? close() : openActions())}
            >
              <DotsThreeIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          </TooltipLabel>
        </>
      )}
      {picker && current && (
        <SidebarPopover
          anchor={trigger}
          open={popup === 'picker'}
          label={t('sidebar.switchProject')}
          searchable
          onClose={close}
        >
          <ProjectChoices
            {...picker}
            pinned={pinned}
            current={id}
            onSelect={(item) => {
              close()
              trigger.current?.focus({ preventScroll: true })
              if (item.project.id !== id) onSelect(item)
            }}
          />
        </SidebarPopover>
      )}
      <SidebarPopover
        anchor={tree ? actions : trigger}
        align={tree ? 'end' : 'start'}
        open={popup === 'actions'}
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
          <PlusSquareIcon size={16} aria-hidden="true" />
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
          {isPinned ? (
            <PushPinSlashIcon size={16} aria-hidden="true" />
          ) : (
            <PushPinIcon size={16} aria-hidden="true" />
          )}
          {isPinned ? t('sidebar.unpin') : t('sidebar.pin')}
        </button>
        <button type="button" role="menuitem" onClick={() => setPopup('remove')}>
          <XIcon size={16} aria-hidden="true" />
          {t('sidebar.removeProjectFromList')}
        </button>
      </SidebarPopover>
      <BranchWorkspaceForm
        id={id + '-branch-workspace-form'}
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
  onSelect
}: Picker<T> & { current: string; pinned: readonly string[]; onSelect: (item: T) => void }) {
  const { t } = useI18n()
  const [search, setSearch] = useState('')
  const query = search.trim().toLocaleLowerCase()
  const matching = ordered.filter((item) => item.project.name.toLocaleLowerCase().includes(query))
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
            <CheckIcon
              size={14}
              aria-hidden="true"
              style={{ visibility: item.project.id === current ? 'visible' : 'hidden' }}
            />
            <span className="project-card__name truncate">{item.project.name}</span>
            {query && pinned.includes(item.project.id) && (
              <PushPinIcon size={12} weight="fill" aria-hidden="true" />
            )}
          </button>
        ))}
      </>
    ) : null
  const unpinned = ordered.filter((item) => !pinned.includes(item.project.id))
  return (
    <>
      <label className="sidebar-popover__search">
        <MagnifyingGlassIcon size={15} aria-hidden="true" />
        <input
          autoComplete="off"
          spellCheck={false}
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t('sidebar.searchProjects')}
          placeholder={t('sidebar.searchProjects')}
        />
      </label>
      <div className="sidebar-popover__results">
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
      </div>
    </>
  )
}
