import '../styles/choice-select.css'
import { focusChoiceMenu, navigateChoiceMenu } from '../menus/choiceMenuNavigation'
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown'
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check'
import { AnchoredSurfaceMotion } from '../components/SurfaceMotion'
import { useMenuOptionHighlightMotion } from '../hooks/useMenuOptionHighlightMotion'
import { useOutsidePointerDismiss } from '../hooks/useOutsidePointerDismiss'

function ChoiceLabel({
  label,
  icon,
  fontFamily
}: {
  readonly label: string
  readonly icon?: ReactNode
  readonly fontFamily?: string
}) {
  const text = <span style={fontFamily ? { fontFamily } : undefined}>{label}</span>
  return icon ? (
    <span className="choice-select-identity">
      {icon}
      {text}
    </span>
  ) : (
    text
  )
}

export function ChoiceSelect({
  active = true,
  align = 'start',
  label,
  value,
  options,
  onChange,
  onOpen,
  search,
  action,
  menuWidth = search ? 272 : action ? 224 : 200,
  className = '',
  menuClassName = '',
  pointerPolicy = 'consume'
}: {
  readonly active?: boolean
  readonly align?: 'start' | 'end'
  readonly menuWidth?: number | 'content'
  readonly menuClassName?: string
  readonly className?: string
  readonly pointerPolicy?: 'consume' | 'passthrough'
  readonly label: string
  readonly value: string
  readonly onOpen?: () => void
  readonly search?: {
    readonly label: string
    readonly empty: string
    readonly loading?: string
    readonly onOpen: () => void
  }
  readonly action?: {
    readonly label: string
    readonly icon?: ReactNode
    readonly onSelect: () => void
  }
  readonly options: readonly {
    readonly value: string
    readonly label: string
    readonly icon?: ReactNode
    readonly disabled?: boolean
    readonly fontFamily?: string
  }[]
  readonly onChange: (value: string) => void
}) {
  const id = useId()
  const anchor = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const initialFocus = useRef<'container' | 'first' | 'last'>('container')
  const [expanded, setExpanded] = useState(false)
  const [query, setQuery] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const searchable = Boolean(search)
  const filter = query.trim().toLowerCase()
  const selected = options.find((option) => option.value === value)
  const visible =
    searchable && filter
      ? options.filter((option) => option.label.toLowerCase().includes(filter))
      : options
  const open = active && expanded
  function show(focus: typeof initialFocus.current) {
    initialFocus.current = focus
    setQuery('')
    onOpen?.()
    search?.onOpen()
    setExpanded(true)
  }
  // A hidden owner cannot leave a portal interactive or reopen it on its next visit.
  if (!active && expanded) setExpanded(false)
  const [position, setPosition] = useState<CSSProperties>({ top: 0, left: 0 })
  const { highlightRef, interactionProps } = useMenuOptionHighlightMotion()
  function close(restore: boolean) {
    setExpanded(false)
    if (restore) anchor.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!open) return
    let frame: number | null = null
    const positionMenu = () => {
      if (!anchor.current) return
      const rect = anchor.current.getBoundingClientRect()
      const maxWidth = Math.min(300, window.innerWidth - 32)
      // Read layout size, unaffected by the opening animation's scale.
      const preferred = menuWidth === 'content' ? (popup.current?.offsetWidth ?? 0) : menuWidth
      const width = Math.min(maxWidth, Math.max(preferred, rect.width))
      const left = align === 'end' ? rect.right - width : rect.left
      const below = window.innerHeight - rect.bottom - 22
      const upward = below < 180 && rect.top > below
      const nextPosition: CSSProperties = {
        ...(upward ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
        // Anchor the trailing edge while labels change, unless the menu would run off the left.
        ...(menuWidth === 'content' && align === 'end' && left >= 16
          ? { right: Math.max(16, window.innerWidth - rect.right) }
          : { left: Math.max(16, Math.min(left, window.innerWidth - width - 16)) }),
        ...(menuWidth === 'content'
          ? { width: 'max-content', minWidth: Math.min(rect.width, maxWidth), maxWidth }
          : { width }),
        maxHeight: Math.max(48, Math.min(320, upward ? rect.top - 22 : below))
      }
      setPosition((current) =>
        current.top === nextPosition.top &&
        current.bottom === nextPosition.bottom &&
        current.left === nextPosition.left &&
        current.right === nextPosition.right &&
        current.width === nextPosition.width &&
        current.minWidth === nextPosition.minWidth &&
        current.maxWidth === nextPosition.maxWidth &&
        current.maxHeight === nextPosition.maxHeight
          ? current
          : nextPosition
      )
    }
    const schedulePosition = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        positionMenu()
      })
    }
    // Canvas and editor motion changes ancestor transforms without a DOM scroll event.
    const ancestors: HTMLElement[] = []
    for (
      let element: HTMLElement | null = anchor.current;
      element;
      element = element.parentElement
    ) {
      ancestors.push(element)
    }
    const mutations = new MutationObserver(schedulePosition)
    const resize =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedulePosition)
    for (const element of ancestors) {
      mutations.observe(element, { attributes: true, attributeFilter: ['style', 'class'] })
      resize?.observe(element)
    }
    if (menuWidth === 'content' && popup.current) resize?.observe(popup.current)
    const scroll = (event: Event) => {
      if (!popup.current?.contains(event.target as Node)) positionMenu()
    }
    positionMenu()
    if (searchInput.current) searchInput.current.focus({ preventScroll: true })
    else focusChoiceMenu(popup.current, initialFocus.current)
    window.addEventListener('resize', positionMenu)
    document.addEventListener('scroll', scroll, true)
    return () => {
      mutations.disconnect()
      resize?.disconnect()
      if (frame !== null) cancelAnimationFrame(frame)
      window.removeEventListener('resize', positionMenu)
      document.removeEventListener('scroll', scroll, true)
    }
  }, [open, align, menuWidth])
  useLayoutEffect(() => {
    const menu = results.current ?? popup.current
    if (!open || !menu || !position.maxHeight || initialFocus.current !== 'container') return
    if (searchable) menu.scrollTop = 0
    if (query) return
    const selected = menu.querySelector<HTMLElement>('[aria-checked="true"]')
    if (selected && selected.offsetTop + selected.offsetHeight > menu.clientHeight) {
      menu.scrollTop = selected.offsetTop - (menu.clientHeight - selected.offsetHeight) / 2
    }
  }, [open, position.maxHeight, searchable, query, visible.length])
  useOutsidePointerDismiss({
    active: open,
    pointerPolicy,
    isInside: (target) =>
      Boolean(anchor.current?.contains(target) || popup.current?.contains(target)),
    onDismiss: () => close(false)
  })

  const items = (
    <>
      {/* A translated highlight from the previous search can extend the new scroll range. */}
      <span
        key={query}
        ref={highlightRef}
        aria-hidden="true"
        className="menu-option-highlight-motion"
      />
      {visible.map((option) => (
        <button
          key={option.value}
          disabled={option.disabled}
          data-choice-value={option.value}
          type="button"
          role="menuitemradio"
          aria-checked={option.value === value}
          className="menu-option-highlight-target"
          data-menu-option-highlight
          onClick={() => {
            onChange(option.value)
            close(true)
          }}
        >
          <ChoiceLabel icon={option.icon} label={option.label} fontFamily={option.fontFamily} />
          {option.value === value ? <CheckIcon size={15} aria-hidden="true" /> : null}
        </button>
      ))}
    </>
  )

  return (
    <>
      <button
        ref={anchor}
        className={`choice-select-trigger directional-menu-trigger ${className}`}
        type="button"
        disabled={!active}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          if (open) close(false)
          else show('container')
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            event.stopPropagation()
            show(searchable ? 'container' : event.key === 'ArrowDown' ? 'first' : 'last')
          }
        }}
      >
        <ChoiceLabel icon={selected?.icon} label={selected?.label ?? value} />
        <CaretDownIcon size={12} aria-hidden="true" />
      </button>
      <AnchoredSurfaceMotion
        ref={popup}
        id={id}
        open={open}
        portalContainer={document.body}
        springPreset="directional-menu"
        className={`choice-select-menu anchored-surface-motion directional-menu-surface menu-option-highlight-container ${menuClassName}`}
        data-side={position.bottom === undefined ? 'bottom' : 'top'}
        data-fit-content={menuWidth === 'content' ? '' : undefined}
        data-shortcut-capture=""
        style={position}
        role="menu"
        aria-label={label}
        tabIndex={-1}
        {...interactionProps}
        onKeyDown={(event) => {
          if (search && event.target === searchInput.current) {
            if (event.nativeEvent.isComposing) {
              event.stopPropagation()
              return
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              event.stopPropagation()
              const match = visible.find(
                (option) => !option.disabled && (filter || option.value === value)
              )
              if (match) {
                onChange(match.value)
                close(true)
              }
              return
            }
            if (!['Escape', 'Tab', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
              event.stopPropagation()
              return
            }
          }
          if (
            search &&
            event.key === 'ArrowUp' &&
            event.target === popup.current?.querySelector('button:enabled')
          ) {
            event.stopPropagation()
            event.preventDefault()
            searchInput.current?.focus({ preventScroll: true })
            return
          }
          navigateChoiceMenu(event, () => close(true))
        }}
      >
        {search && (
          <div className="choice-select-search">
            <MagnifyingGlassIcon size={15} aria-hidden="true" />
            <input
              ref={searchInput}
              type="search"
              aria-label={search.label}
              placeholder={search.label}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              spellCheck={false}
              autoComplete="off"
            />
          </div>
        )}
        {search || action ? (
          <div
            ref={results}
            data-loading={search?.loading ? '' : undefined}
            className="choice-select-results menu-option-highlight-container"
          >
            {items}
            {search && (search.loading || !visible.length) && (
              <div role="status" className="choice-select-empty">
                {search.loading ?? search.empty}
              </div>
            )}
          </div>
        ) : (
          items
        )}
        {action && (
          <div className="choice-select-action">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                close(true)
                action.onSelect()
              }}
            >
              {action.icon}
              <span>{action.label}</span>
            </button>
          </div>
        )}
      </AnchoredSurfaceMotion>
    </>
  )
}
