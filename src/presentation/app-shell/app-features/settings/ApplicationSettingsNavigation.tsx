import { SettingsSearch } from './SettingsSearch'
import { paneTitles, type SearchDestination } from './settingsSearchIndex'
import { BellIcon } from '@phosphor-icons/react/dist/csr/Bell'
import { PaletteIcon } from '@phosphor-icons/react/dist/csr/Palette'
import { GearSixIcon } from '@phosphor-icons/react/dist/csr/GearSix'
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type RefObject
} from 'react'
import { KeyboardIcon } from '@phosphor-icons/react/dist/csr/Keyboard'
import { GitBranchIcon } from '@phosphor-icons/react/dist/csr/GitBranch'
import { TerminalCommandIcon } from '../../../shared/components/TerminalCommandIcon'
import { WorkbenchIcon } from '../../../shared/components/WorkbenchIcons'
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

const icons = {
  general: GearSixIcon,
  appearance: PaletteIcon,
  shortcuts: KeyboardIcon,
  notify: BellIcon,
  workspace: GitBranchIcon,
  terminal: TerminalCommandIcon,
  agents: ({ size }: { size: number }) => <WorkbenchIcon role="agent" size={size} />,
  mcp: PlugsConnectedIcon,
  diagnostics: BugIcon,
  about: InfoIcon
} as const

interface NavigationProps {
  readonly activePane: ApplicationSettingsPane
  readonly onSelect: (pane: ApplicationSettingsPane) => void
}

export function ApplicationSettingsNavigation({
  activePane,
  onSelect,
  backButton,
  onChoose,
  onSearch
}: NavigationProps & {
  backButton: ReactNode
  onChoose: (result: SearchDestination) => void
  onSearch: () => void
}) {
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
  const title = t(paneTitles[activePane])
  // About keeps the product name as its content heading.
  const Current = activePane === 'about' ? 'span' : 'h2'
  return (
    <>
      <SettingsSearch
        compact={compact}
        onChoose={onChoose}
        backButton={backButton}
        onSearch={onSearch}
      >
        {!compact && (
          <SettingsSidebar
            activePane={activePane}
            onSelect={onSelect}
            navigationRef={navigationRef}
          />
        )}
      </SettingsSearch>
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
                label: t(paneTitles[value])
              }))}
              onChange={(value) => {
                const pane = applicationSettingsPaneOrder.find((key) => key === value)
                if (pane) onSelect(pane)
              }}
            />
          </nav>
        )}
      </div>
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
        const Icon = icons[pane]
        return (
          <button
            key={pane}
            type="button"
            data-selection-motion-option={pane}
            aria-current={activePane === pane ? 'page' : undefined}
            onClick={() => onSelect(pane)}
          >
            <Icon size={17} aria-hidden="true" />
            <span>{t(paneTitles[pane])}</span>
          </button>
        )
      })}
    </nav>
  )
}
