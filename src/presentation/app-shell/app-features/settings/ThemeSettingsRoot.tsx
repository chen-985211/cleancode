import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent
} from 'react'

import type { ThemePreference } from './themePreference'
import { useI18n } from '../../../i18n/useI18n'
import { OverlaySurfaceMotion } from '../../shell/AppShellSurfaceMotion'
import { TooltipLabel } from '../../../shared/components/Tooltip'
import { useThemePreference } from './useThemePreference'
import { useInterruptibleSurfaceFocusRestore } from '../../../shared/hooks/useInterruptibleSurfaceFocusRestore'
import { useSelectionFeedbackMotion } from '../../../shared/hooks/useSelectionMotion'
import { useToolbarUtilityButtonMotion } from '../../../shared/hooks/useToolbarUtilityButtonMotion'

const themePreferences: readonly ThemePreference[] = ['system', 'light', 'dark']

export function ThemeSettingsRoot() {
  const [isOpen, setIsOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const dialogRef = useRef<HTMLElement | null>(null)
  const triggerMotionProps = useToolbarUtilityButtonMotion(triggerRef, {
    settleImmediately: isOpen
  })
  const { beginFocusRestore, cancelFocusRestore, completeFocusRestore } =
    useInterruptibleSurfaceFocusRestore(dialogRef, triggerRef)
  const { preference, selectPreference } = useThemePreference()
  const { t } = useI18n()
  const closeSettings = useCallback((): void => {
    beginFocusRestore()
    setIsOpen(false)
  }, [beginFocusRestore])

  useEffect(() => {
    if (!isOpen) {
      return undefined
    }

    closeButtonRef.current?.focus()
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closeSettings()
      }
    }
    document.addEventListener('keydown', closeOnEscape)

    return () => {
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [closeSettings, isOpen])

  return (
    <>
      <TooltipLabel content={t('theme.settings')} side="bottom">
        <button
          ref={triggerRef}
          className="theme-settings-trigger toolbar-utility-button"
          type="button"
          aria-label={t('theme.settings')}
          aria-controls="theme-settings-dialog"
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          {...triggerMotionProps}
          onClick={() => {
            cancelFocusRestore()
            setIsOpen(true)
          }}
        >
          <span className="theme-settings-trigger__palette-icon" aria-hidden="true" />
        </button>
      </TooltipLabel>
      <OverlaySurfaceMotion
        id="theme-settings-dialog"
        className="theme-settings-backdrop overlay-surface-motion overlay-surface-motion--drawer-right"
        springPreset="drawer-right"
        role="dialog"
        aria-modal="true"
        aria-labelledby="theme-settings-title"
        open={isOpen}
        onExitComplete={completeFocusRestore}
        onMouseDown={closeFromBackdrop}
        onKeyDown={(event) => trapDialogFocus(event, dialogRef.current)}
      >
        <aside ref={dialogRef} className="theme-settings-drawer overlay-surface-motion__content">
          <div className="theme-settings-drawer__header">
            <div>
              <h2 id="theme-settings-title">{t('theme.settings')}</h2>
              <p>{t('theme.description')}</p>
            </div>
            <TooltipLabel content={t('theme.close')} side="left">
              <button
                ref={closeButtonRef}
                className="theme-settings-drawer__close"
                type="button"
                aria-label={t('theme.close')}
                onClick={closeSettings}
              >
                <XIcon size={18} weight="bold" aria-hidden="true" />
              </button>
            </TooltipLabel>
          </div>
          <fieldset className="theme-settings-options">
            <legend>{t('theme.section')}</legend>
            <div className="theme-settings-options__grid">
              {themePreferences.map((option) => (
                <ThemeOption
                  key={option}
                  option={option}
                  selected={preference === option}
                  label={themeLabel(option)}
                  onSelect={selectPreference}
                />
              ))}
            </div>
          </fieldset>
        </aside>
      </OverlaySurfaceMotion>
    </>
  )

  function closeFromBackdrop(event: MouseEvent<HTMLDivElement>): void {
    if (event.target === event.currentTarget) {
      closeSettings()
    }
  }

  function themeLabel(option: ThemePreference): string {
    if (option === 'system') return t('theme.system')
    if (option === 'light') return t('theme.light')
    return t('theme.dark')
  }
}

export function ThemeOption({
  name = 'theme-preference',
  label,
  onSelect,
  option,
  selected
}: {
  readonly name?: string
  readonly label: string
  readonly onSelect: (preference: ThemePreference) => void
  readonly option: ThemePreference
  readonly selected: boolean
}) {
  const selectionMotionRef = useSelectionFeedbackMotion(selected)

  return (
    <label className="theme-option">
      <input
        type="radio"
        name={name}
        value={option}
        checked={selected}
        onChange={() => onSelect(option)}
      />
      <span ref={selectionMotionRef} className="theme-option__preview" aria-hidden="true">
        {option !== 'dark' && <ThemePreviewWindow theme="light" />}
        {option !== 'light' && <ThemePreviewWindow theme="dark" />}
        {selected && (
          <span className="theme-option__check">
            <CheckIcon size={13} weight="bold" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="theme-option__label">{label}</span>
    </label>
  )
}

function ThemePreviewWindow({ theme }: { theme: 'light' | 'dark' }) {
  return (
    <svg
      className={`theme-option__window theme-option__window--${theme}`}
      viewBox="0 0 144 90"
      preserveAspectRatio="none"
    >
      <rect width="26" height="90" fill="var(--theme-preview-sidebar)" />
      <rect x="4" y="24" width="18" height="9" rx="3" opacity=".55" />
      <path
        d="M8 16h10M8 39h10M8 49h7"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <rect x="38" y="13" width="38" height="5" rx="2.5" />
      <rect x="38" y="27" width="94" height="51" rx="5" fill="var(--theme-preview-surface)" />
      <path d="M38 52.5h94" stroke="currentColor" opacity=".5" />
      <rect x="46" y="38" width="35" height="4" rx="2" />
      <rect x="46" y="63" width="25" height="4" rx="2" />
      <rect x="110" y="36" width="14" height="8" rx="4" />
      <rect x="110" y="61" width="14" height="8" rx="4" opacity=".55" />
    </svg>
  )
}

function trapDialogFocus(event: KeyboardEvent<HTMLElement>, dialog: HTMLElement | null): void {
  if (event.key !== 'Tab' || !dialog) {
    return
  }

  const focusable = Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled):not([type="radio"]), input[type="radio"]:checked:not(:disabled)'
    )
  )
  const first = focusable[0]
  const last = focusable.at(-1)

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last?.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first?.focus()
  }
}
