import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/csr/ArrowSquareOut'
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree'
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/csr/SlidersHorizontal'
import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'

import { useI18n } from '../../../../presentation/i18n/useI18n'
import { AnchoredSurfaceMotion } from '../../../../presentation/shared/components/SurfaceMotion'
import { useMenuOptionHighlightMotion } from '../../../../presentation/shared/hooks/useMenuOptionHighlightMotion'
import { useOutsidePointerDismiss } from '../../../../presentation/shared/hooks/useOutsidePointerDismiss'
import { useSelectionFeedbackMotion } from '../../../../presentation/shared/hooks/useSelectionMotion'
import {
  focusChoiceMenu,
  navigateChoiceMenu,
  type ChoiceMenuInitialFocus
} from '../../../../presentation/shared/menus/choiceMenuNavigation'
import type { AgentProviderDescriptor } from '../../application/ports/AgentProviderContribution'

export function AgentSettingsMenu({
  provider,
  enabled,
  settingsDisabled,
  onEdit,
  onToggle
}: {
  readonly provider: AgentProviderDescriptor
  readonly enabled: boolean
  readonly settingsDisabled: boolean
  readonly onEdit: (trigger: HTMLButtonElement) => void
  readonly onToggle: () => void
}) {
  const { t } = useI18n()
  const id = useId()
  const label = t('settings.agents.configureAgent', { agent: provider.displayName })
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [initialFocus, setInitialFocus] = useState<ChoiceMenuInitialFocus | null>(null)
  const open = initialFocus !== null
  const [position, setPosition] = useState<CSSProperties>({})
  const { highlightRef, interactionProps } = useMenuOptionHighlightMotion()

  function close() {
    setInitialFocus(null)
    trigger.current?.focus({ preventScroll: true })
  }

  useOutsidePointerDismiss({
    active: open,
    isInside: (target) =>
      Boolean(trigger.current?.contains(target) || menu.current?.contains(target)),
    onDismiss: () => setInitialFocus(null)
  })

  useLayoutEffect(() => {
    const anchor = trigger.current
    const popup = menu.current
    if (!initialFocus || !anchor || !popup) return
    const place = () => {
      const rect = anchor.getBoundingClientRect()
      const below = window.innerHeight - rect.bottom - 18
      const above = rect.top - 18
      const upward = below < popup.scrollHeight + 2 && above > below
      setPosition({
        left: Math.max(12, Math.min(window.innerWidth - 12, rect.right) - popup.offsetWidth),
        ...(upward ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
        maxHeight: Math.max(40, upward ? above : below)
      })
    }
    const onScroll = (event: Event) => {
      if (!popup.contains(event.target as Node)) place()
    }
    const visibility =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) close()
          })
    visibility?.observe(anchor)
    place()
    focusChoiceMenu(popup, initialFocus)
    window.addEventListener('resize', place)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      visibility?.disconnect()
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [initialFocus])

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="agent-settings-more directional-menu-trigger"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(event) =>
          setInitialFocus(open ? null : event.detail === 0 ? 'first' : 'container')
        }
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          event.stopPropagation()
          setInitialFocus(event.key === 'ArrowDown' ? 'first' : 'last')
        }}
      >
        <DotsThreeIcon size={18} weight="bold" aria-hidden="true" />
      </button>
      <AnchoredSurfaceMotion
        ref={menu}
        id={id}
        open={open}
        portalContainer={document.body}
        springPreset="directional-menu"
        className="agent-settings-menu agent-settings-portal choice-select-menu anchored-surface-motion directional-menu-surface menu-option-highlight-container"
        data-side={position.bottom === undefined ? 'bottom' : 'top'}
        data-shortcut-capture=""
        role="menu"
        aria-label={label}
        tabIndex={-1}
        style={position}
        {...interactionProps}
        onKeyDown={(event) => navigateChoiceMenu(event, close)}
      >
        <span ref={highlightRef} aria-hidden="true" className="menu-option-highlight-motion" />
        <button
          type="button"
          role="menuitemcheckbox"
          className="menu-option-highlight-target"
          data-menu-option-highlight
          aria-label={t('settings.agents.enableAgent', { agent: provider.displayName })}
          aria-checked={enabled}
          disabled={settingsDisabled}
          onClick={() => {
            close()
            onToggle()
          }}
        >
          {t('settings.agents.enabled')}
          <MenuSwitch enabled={enabled} />
        </button>
        {provider.launch && (
          <button
            type="button"
            role="menuitem"
            className="menu-option-highlight-target"
            data-menu-option-highlight
            aria-haspopup="dialog"
            disabled={settingsDisabled}
            onClick={() => {
              setInitialFocus(null)
              if (trigger.current) onEdit(trigger.current)
            }}
          >
            {t('settings.agents.launchSettings')}
            <SlidersHorizontalIcon size={16} aria-hidden="true" />
          </button>
        )}
        {provider.documentationUrl && (
          <a
            role="menuitem"
            className="menu-option-highlight-target"
            data-menu-option-highlight
            href={provider.documentationUrl}
            rel="noreferrer"
            target="_blank"
            onClick={close}
          >
            {t('settings.agents.documentation')}
            <ArrowSquareOutIcon size={15} aria-hidden="true" />
          </a>
        )}
      </AnchoredSurfaceMotion>
    </>
  )
}

function MenuSwitch({ enabled }: { readonly enabled: boolean }) {
  const switchRef = useSelectionFeedbackMotion(enabled)
  return (
    <span ref={switchRef} className="application-settings-switch" aria-hidden="true">
      <span />
    </span>
  )
}
