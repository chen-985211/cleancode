import { HardDrivesIcon } from '@phosphor-icons/react/dist/csr/HardDrives'
import { BellIcon } from '@phosphor-icons/react/dist/csr/Bell'
import { PaletteIcon } from '@phosphor-icons/react/dist/csr/Palette'
import { GearSixIcon } from '@phosphor-icons/react/dist/csr/GearSix'
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type RefObject
} from 'react'
import { KeyboardIcon } from '@phosphor-icons/react/dist/csr/Keyboard'
import { GitBranchIcon } from '@phosphor-icons/react/dist/csr/GitBranch'
import { TerminalCommandIcon } from '../../../shared/components/TerminalCommandIcon'
import { RobotIcon } from '@phosphor-icons/react/dist/csr/Robot'
import { PlugsConnectedIcon } from '@phosphor-icons/react/dist/csr/PlugsConnected'
import { BugIcon } from '@phosphor-icons/react/dist/csr/Bug'
import { InfoIcon } from '@phosphor-icons/react/dist/csr/Info'
import { useI18n } from '../../../i18n/useI18n'
import { ChoiceSelect } from '../../../shared/components/ChoiceSelect'
import { useSelectionIndicatorMotion } from '../../../shared/hooks/useSelectionMotion'
import {
  applicationSettingsPaneOrder,
  type ApplicationSettingsPane
} from './applicationSettingsPaneMotion'

const panes = {
  general: { icon: GearSixIcon, titleKey: 'settings.general.title' },
  appearance: { icon: PaletteIcon, titleKey: 'settings.interface.title' },
  shortcuts: { icon: KeyboardIcon, titleKey: 'settings.shortcuts.title' },
  notify: { icon: BellIcon, titleKey: 'settings.notify.title' },
  workspace: { icon: GitBranchIcon, titleKey: 'settings.workspace.title' },
  terminal: { icon: TerminalCommandIcon, titleKey: 'settings.terminal.title' },
  agents: { icon: RobotIcon, titleKey: 'settings.agents.title' },
  mcp: { icon: PlugsConnectedIcon, titleKey: 'settings.mcp.title' },
  storage: { icon: HardDrivesIcon, titleKey: 'settings.storage.title' },
  diagnostics: { icon: BugIcon, titleKey: 'settings.diagnostics.title' },
  about: { icon: InfoIcon, titleKey: 'settings.about.title' }
} as const

interface NavigationProps {
  readonly activePane: ApplicationSettingsPane
  readonly onSelect: (pane: ApplicationSettingsPane) => void
}

export function ApplicationSettingsNavigation({ activePane, onSelect }: NavigationProps) {
  const { t } = useI18n()
  const navigationRef = useRef<HTMLElement>(null)
  const transferFocusRef = useRef(false)
  const media = useMemo(() => window.matchMedia?.('(max-width: 680px)'), [])
  const subscribe = useCallback(
    (notify: () => void) => {
      const onChange = () => {
        // Capture focus before React unmounts the old navigation and its portaled menu.
        const nav = navigationRef.current
        const menuId = nav?.querySelector('[aria-controls]')?.getAttribute('aria-controls')
        const menu = menuId ? document.getElementById(menuId) : null
        transferFocusRef.current = Boolean(
          nav?.contains(document.activeElement) || menu?.contains(document.activeElement)
        )
        notify()
      }
      media?.addEventListener('change', onChange)
      return () => media?.removeEventListener('change', onChange)
    },
    [media]
  )
  const compact = useSyncExternalStore(subscribe, () => media?.matches ?? false)
  useLayoutEffect(() => {
    if (!transferFocusRef.current) return
    transferFocusRef.current = false
    if (document.activeElement !== document.body) return
    navigationRef.current
      ?.querySelector<HTMLButtonElement>(compact ? 'button' : 'button[aria-current="page"]')
      ?.focus()
  }, [compact])

  const label = t('settings.navigation')
  const title = t(panes[activePane].titleKey)
  // About keeps the product name as its content heading.
  const Current = activePane === 'about' ? 'span' : 'h2'
  return (
    <>
      <div className="application-settings-breadcrumb">
        <h1 id="application-settings-title">{t('settings.title')}</h1>
        <span aria-hidden="true">/</span>
        <Current className="application-settings-current">{title}</Current>
        {compact && (
          <nav ref={navigationRef} aria-label={label} className="application-settings-picker">
            <ChoiceSelect
              label={label}
              value={activePane}
              options={applicationSettingsPaneOrder.map((value) => ({
                value,
                label: t(panes[value].titleKey)
              }))}
              onChange={(value) => {
                const pane = applicationSettingsPaneOrder.find((key) => key === value)
                if (pane) onSelect(pane)
              }}
            />
          </nav>
        )}
      </div>
      {!compact && (
        <SettingsSidebar
          activePane={activePane}
          onSelect={onSelect}
          navigationRef={navigationRef}
        />
      )}
    </>
  )
}

function SettingsSidebar({
  activePane,
  onSelect,
  navigationRef
}: NavigationProps & { readonly navigationRef: RefObject<HTMLElement | null> }) {
  const { t } = useI18n()
  const [containerRef, indicatorRef] = useSelectionIndicatorMotion(activePane)
  const setNavigation = useCallback(
    (node: HTMLElement | null) => {
      navigationRef.current = node
      containerRef(node)
    },
    [containerRef, navigationRef]
  )
  return (
    <nav
      ref={setNavigation}
      className="application-settings-navigation"
      aria-label={t('settings.navigation')}
    >
      <span
        ref={indicatorRef}
        className="selection-motion-indicator application-settings-navigation__selection"
        data-selection-motion-target={activePane}
        aria-hidden="true"
      />
      {applicationSettingsPaneOrder.map((pane) => {
        const { icon: Icon, titleKey } = panes[pane]
        return (
          <button
            key={pane}
            type="button"
            data-selection-motion-option={pane}
            aria-current={activePane === pane ? 'page' : undefined}
            onClick={() => onSelect(pane)}
          >
            <Icon size={17} aria-hidden="true" />
            <span>{t(titleKey)}</span>
          </button>
        )
      })}
    </nav>
  )
}
