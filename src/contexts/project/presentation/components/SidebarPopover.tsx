import {
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { AnchoredSurfaceMotion } from '../../../../presentation/shared/components/SurfaceMotion'
import { useOutsidePointerDismiss } from '../../../../presentation/shared/hooks/useOutsidePointerDismiss'
import {
  focusChoiceMenu,
  navigateChoiceMenu,
  type ChoiceMenuInitialFocus
} from '../../../../presentation/shared/menus/choiceMenuNavigation'
import {
  useSidebarPopoverPosition,
  type SidebarPoint
} from '../view-models/useSidebarPopoverPosition'

interface SidebarPopoverProps {
  readonly className?: string
  readonly anchor: RefObject<HTMLElement | null>
  readonly open: boolean
  readonly label: string
  readonly onClose: () => void
  readonly children: ReactNode
  readonly point?: SidebarPoint
  readonly align?: 'start' | 'end'
  readonly searchable?: boolean
  readonly initialFocus?: ChoiceMenuInitialFocus
}

export function SidebarPopover({
  className = '',
  open,
  anchor,
  label,
  children,
  onClose,
  align,
  point,
  initialFocus = 'first',
  searchable = false
}: SidebarPopoverProps) {
  const menu = useRef<HTMLDivElement>(null)
  const position = useSidebarPopoverPosition(open, anchor, menu, align, point)
  const dismiss = () => {
    onClose()
    anchor.current?.focus({ preventScroll: true })
  }
  useOutsidePointerDismiss({
    active: open,
    isInside: (node) => Boolean(menu.current?.contains(node) || anchor.current?.contains(node)),
    onDismiss: dismiss,
    pointerPolicy: 'consume'
  })
  useLayoutEffect(() => {
    if (!open) return
    if (searchable) menu.current?.querySelector('input')?.focus({ preventScroll: true })
    else focusChoiceMenu(menu.current, initialFocus)
  }, [open, initialFocus, searchable])
  useEffect(() => {
    if (!open) return
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      event.preventDefault()
      onClose()
      anchor.current?.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [open, anchor, onClose])
  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return
    if (!searchable || event.key === 'Escape' || event.key === 'Tab') {
      navigateChoiceMenu(event, dismiss)
      return
    }
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    )
    const index = items.indexOf(event.target as HTMLButtonElement)
    if (event.key === 'Enter' && index < 0) {
      event.preventDefault()
      items[0]?.click()
      return
    }
    if (!items.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    if (index < 0 && ['Home', 'End'].includes(event.key)) return
    event.preventDefault()
    if (event.key === 'Home') items[0]?.focus()
    else if (event.key === 'End') items.at(-1)?.focus()
    else if (event.key === 'ArrowUp' && index === 0) {
      event.currentTarget.querySelector('input')?.focus()
    } else {
      const next = event.key === 'ArrowDown' ? index + 1 : index < 0 ? -1 : index - 1
      items[(next + items.length) % items.length]?.focus()
    }
  }
  return (
    <AnchoredSurfaceMotion
      open={open}
      portalContainer={document.body}
      springPreset="anchored"
      className={'sidebar-popover anchored-surface-motion ' + className}
      role={searchable ? 'dialog' : 'menu'}
      tabIndex={-1}
      aria-label={label}
      ref={menu}
      data-shortcut-capture=""
      data-side={position?.side}
      style={{
        left: position?.left,
        top: position?.top,
        transformOrigin: position?.transformOrigin
      }}
      onKeyDown={handleKey}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null
        if (open && !event.currentTarget.contains(next) && !anchor.current?.contains(next))
          onClose()
      }}
    >
      {children}
    </AnchoredSurfaceMotion>
  )
}
