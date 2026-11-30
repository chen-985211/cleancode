import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

export function useAgentApprovalPanel(approvalId: string | undefined) {
  const panelId = useId()
  const [collapsedId, setCollapsedId] = useState<string>()
  const open = !!approvalId && collapsedId !== approvalId
  const trigger = useRef<HTMLButtonElement>(null)
  const terminal = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const lastTerminalFocus = useRef<HTMLElement | null>(null)
  const ownsFocus = useRef(false)
  const previouslyOpen = useRef(false)

  useLayoutEffect(() => {
    const active = document.activeElement
    const restore =
      ownsFocus.current &&
      (active === document.body ||
        active === trigger.current ||
        terminal.current?.contains(active) ||
        panel.current?.contains(active))
    if (restore) {
      if (open) {
        trigger.current?.focus({ preventScroll: true })
      } else if (previouslyOpen.current) {
        const previous = lastTerminalFocus.current
        const target =
          previous && terminal.current?.contains(previous)
            ? previous
            : (terminal.current?.querySelector<HTMLElement>('textarea, button:enabled') ??
              terminal.current)
        target?.focus({ preventScroll: true })
      }
    }
    previouslyOpen.current = open
  }, [open, approvalId])

  function toggle() {
    ownsFocus.current = true
    setCollapsedId(open ? approvalId : undefined)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (
      !open ||
      event.key !== 'Escape' ||
      event.nativeEvent.isComposing ||
      (event.target !== trigger.current && !panel.current?.contains(event.target as Node))
    )
      return
    event.preventDefault()
    event.stopPropagation()
    toggle()
  }

  return {
    open,
    panel,
    panelId,
    terminal,
    trigger,
    toggle,
    onKeyDown,
    rememberFocus(target: HTMLElement) {
      const inTerminal = terminal.current?.contains(target) === true
      if (inTerminal) lastTerminalFocus.current = target
      ownsFocus.current =
        inTerminal || target === trigger.current || panel.current?.contains(target) === true
    },
    releaseFocus() {
      ownsFocus.current = false
    }
  }
}
