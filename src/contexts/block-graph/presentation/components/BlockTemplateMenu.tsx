import { FolderSimplePlusIcon } from '@phosphor-icons/react/dist/csr/FolderSimplePlus'
import { GlobeHemisphereWestIcon } from '@phosphor-icons/react/dist/csr/GlobeHemisphereWest'
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'

import { useI18n } from '../../../../presentation/i18n/useI18n'
import { AnchoredSurfaceMotion } from '../../../../presentation/shared/components/SurfaceMotion'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import { WorkbenchIcon } from '../../../../presentation/shared/components/WorkbenchIcons'
import { useMenuOptionHighlightMotion } from '../../../../presentation/shared/hooks/useMenuOptionHighlightMotion'
import { useOutsidePointerDismiss } from '../../../../presentation/shared/hooks/useOutsidePointerDismiss'
import {
  focusChoiceMenu,
  navigateChoiceMenu,
  type ChoiceMenuInitialFocus
} from '../../../../presentation/shared/menus/choiceMenuNavigation'
import type { BlockTemplateSnapshot } from '../../application/dto/BlockTemplateSnapshot'

export function BlockTemplateMenu({
  template,
  triggerRef,
  currentProjectId,
  onEdit,
  onMove,
  onRequestDelete
}: {
  readonly template: BlockTemplateSnapshot
  readonly triggerRef: RefObject<HTMLButtonElement | null>
  readonly currentProjectId: string | null
  readonly onEdit: () => void
  readonly onMove: () => void
  readonly onRequestDelete: () => void
}) {
  const { t } = useI18n()
  const id = useId()
  const menuRef = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState<ChoiceMenuInitialFocus | null>(null)
  const open = focus !== null
  const { highlightRef, interactionProps } = useMenuOptionHighlightMotion()
  const name = { name: template.name }
  const label = t('templates.more', name)
  const toGlobal = template.scope.type === 'project'

  useLayoutEffect(() => {
    const menu = menuRef.current
    const trigger = triggerRef.current
    if (!focus || !menu || !trigger) return
    // The CSS anchor can flip above the trigger near the bottom of the drawer.
    menu.dataset.side =
      menu.getBoundingClientRect().top < trigger.getBoundingClientRect().top ? 'top' : 'bottom'
    focusChoiceMenu(menu, focus)
  }, [focus, triggerRef])

  useEffect(() => {
    if (!open) return
    const panel = triggerRef.current?.closest<HTMLElement>('[role="tabpanel"]')
    if (!panel) return
    const dismissOnScroll = () => {
      setFocus(null)
      if (menuRef.current?.contains(document.activeElement)) panel.focus({ preventScroll: true })
    }
    panel.addEventListener('scroll', dismissOnScroll)
    return () => panel.removeEventListener('scroll', dismissOnScroll)
  }, [open, triggerRef])

  useOutsidePointerDismiss({
    active: open,
    isInside: (target) =>
      Boolean(menuRef.current?.contains(target) || triggerRef.current?.contains(target)),
    onDismiss: () => setFocus(null)
  })

  function close() {
    setFocus(null)
    triggerRef.current?.focus({ preventScroll: true })
  }

  const items = [
    {
      label: t('templates.menu.rename'),
      name: t('templates.rename', name),
      icon: <WorkbenchIcon role="edit" size={15} />,
      action: onEdit
    },
    {
      label: t(toGlobal ? 'templates.menu.moveToGlobal' : 'templates.menu.moveToProject'),
      name: t(toGlobal ? 'templates.moveToGlobal' : 'templates.moveToProject', name),
      icon: toGlobal ? (
        <GlobeHemisphereWestIcon size={15} weight="bold" aria-hidden="true" />
      ) : (
        <FolderSimplePlusIcon size={15} weight="bold" aria-hidden="true" />
      ),
      disabled: !toGlobal && !currentProjectId,
      action: onMove
    },
    {
      label: t('templates.menu.delete'),
      name: t('templates.delete', name),
      icon: <WorkbenchIcon role="delete" size={15} />,
      action: onRequestDelete
    }
  ]

  return (
    <>
      <TooltipLabel content={label} disabled={open} side="left">
        <button
          ref={triggerRef}
          type="button"
          className="block-template-button block-template-more directional-menu-trigger"
          aria-label={label}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-controls={open ? id : undefined}
          onClick={() => setFocus(open ? null : 'container')}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
            event.preventDefault()
            setFocus(event.key === 'ArrowDown' ? 'first' : 'last')
          }}
        >
          <WorkbenchIcon role="more" size={18} />
        </button>
      </TooltipLabel>
      <AnchoredSurfaceMotion
        ref={menuRef}
        id={id}
        open={open}
        springPreset="directional-menu"
        className="block-template-menu anchored-surface-motion directional-menu-surface menu-option-highlight-container"
        {...interactionProps}
        role="menu"
        tabIndex={-1}
        aria-label={label}
        onKeyDown={(event) => navigateChoiceMenu(event, close)}
      >
        <span ref={highlightRef} aria-hidden="true" className="menu-option-highlight-motion" />
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            className="menu-option-highlight-target"
            data-menu-option-highlight
            role="menuitem"
            tabIndex={-1}
            aria-label={item.name}
            disabled={item.disabled}
            onClick={() => {
              close()
              item.action()
            }}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </AnchoredSurfaceMotion>
    </>
  )
}
