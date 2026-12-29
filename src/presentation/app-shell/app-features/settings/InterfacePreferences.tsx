import { saveLocalPreference } from '../../../shared/localPreferenceWrites'
import { ExecutablePreference } from './ExecutablePreference'
import { FontPreference } from './FontPreference'
import { isFontFamily } from '../../../shared/fonts/localFonts'
import { SunIcon } from '@phosphor-icons/react/dist/csr/Sun'
import { MoonIcon } from '@phosphor-icons/react/dist/csr/Moon'
import { MonitorIcon } from '@phosphor-icons/react/dist/csr/Monitor'
import { ElasticSegmentedControl } from '../../../shared/components/ElasticSegmentedControl'
import { ApplicationSettingsSwitch } from '../../../shared/components/ApplicationSettingsSwitch'
import type {
  DesktopPreferencesApi,
  LoginItemState
} from '../../../../platform/ipc/desktopPreferences'
import { useDesktopPreferences } from './useDesktopPreferences'
import { useId, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react'
import { useI18n } from '../../../i18n/useI18n'
import { localeDefinitions, supportedLocales } from '../../../i18n/locale'
import type { useThemePreference } from './useThemePreference'
import {
  PreferenceToggle,
  PreferenceGroup,
  FontSizeControl,
  PreferenceRow,
  PreferenceSelect
} from './PreferenceRow'
// The v1 storage format uses 50–150. Keep that offset at the storage boundary.
const contrastOffset = 50
// The CSS scale is based on 14 px, independent of the user's default or saved size.
const cssBaseSize = 14
const defaults = { font: '', size: '13', contrast: 35 }
let state = load()
function load() {
  try {
    const data = JSON.parse(localStorage.getItem('cleancode.interface.v1') ?? '{}')
    return {
      font: isFontFamily(data.font) ? data.font : defaults.font,
      size: ['12', '13', '14', '15', '16', '17'].includes(data.size)
        ? String(data.size)
        : defaults.size,
      contrast:
        Number.isInteger(data.contrast) && data.contrast >= 50 && data.contrast <= 150
          ? Number(data.contrast) - contrastOffset
          : defaults.contrast
    }
  } catch {
    return defaults
  }
}
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
function change(update: Partial<typeof state>) {
  state = { ...state, ...update }
  saveLocalPreference('interface', () =>
    localStorage.setItem(
      'cleancode.interface.v1',
      JSON.stringify({ ...state, contrast: state.contrast + contrastOffset })
    )
  )
  listeners.forEach((fn) => fn())
}
const read = () => state
export function InterfacePreferences() {
  const value = useSyncExternalStore(subscribe, read)
  useLayoutEffect(() => {
    const root = document.documentElement
    if (value.font)
      root.style.setProperty(
        '--cc-interface-font',
        value.font === 'system' ? 'system-ui' : JSON.stringify(value.font) + ', Geist'
      )
    else root.style.removeProperty('--cc-interface-font')
    root.style.setProperty('--ui-step', Number(value.size) - cssBaseSize + 'px')
    root.style.setProperty('--canvas-contrast-offset', String(value.contrast - defaults.contrast))
  }, [value])
  return null
}
function LoginItemToggle({
  state,
  disabled,
  change
}: {
  disabled: boolean
  state?: LoginItemState
  change: (enabled: boolean) => void
}) {
  const { t } = useI18n()
  const id = useId()
  const title = t('settings.launchAtLogin')
  const reason = {
    development: t('settings.loginDevelopment'),
    'requires-approval': t('settings.loginApproval'),
    blocked: t('settings.loginBlocked'),
    unavailable: t('settings.loginUnavailable'),
    enabled: undefined,
    disabled: undefined
  } satisfies Record<LoginItemState, string | undefined>
  const note = state && reason[state]
  return (
    <PreferenceRow titleKey="settings.launchAtLogin">
      {note && (
        <small className="pref-login-note" id={id}>
          {note}
        </small>
      )}
      <ApplicationSettingsSwitch
        label={title}
        checked={state === 'enabled'}
        disabled={disabled || (state !== 'enabled' && state !== 'disabled')}
        aria-describedby={note ? id : undefined}
        onClick={() => change(state === 'disabled')}
      />
    </PreferenceRow>
  )
}
export function GeneralSettingsPane() {
  const api = window.cleancode?.preferences
  const { locale, selectLocale, t } = useI18n()
  return (
    <div className="prefs-pane">
      <PreferenceGroup titleKey="settings.general.system" className="prefs-general">
        <PreferenceSelect
          titleKey="settings.language"
          value={locale}
          change={selectLocale}
          choices={supportedLocales.map((id) => [id, t(localeDefinitions[id].labelKey)] as const)}
        />
        {api && <DesktopPreferences api={api} />}
      </PreferenceGroup>
      {!api && <small>{t('settings.desktopOnly')}</small>}
    </div>
  )
}

function DesktopPreferences({ api }: { api: DesktopPreferencesApi }) {
  const { t } = useI18n()
  const { data, update, pending, failures, readFailed, retry } = useDesktopPreferences(api)
  return (
    <fieldset className="prefs-fields">
      <LoginItemToggle
        state={data?.loginItem}
        disabled={pending.has('openAtLogin')}
        change={(enabled) => void update('openAtLogin', enabled)}
      />
      {(['minimizeToTray', 'background', 'awake'] as const).map((key) => (
        <PreferenceToggle
          key={key}
          titleKey={`settings.${key}`}
          checked={data?.[key] ?? false}
          disabled={!data || pending.has(key)}
          change={(enabled) => void update(key, enabled)}
        />
      ))}
      {(readFailed || failures.size > 0) && (
        <div role="alert" className="executable-message">
          {t('settings.saveError')}
          {readFailed && (
            <button type="button" className="settings-action" onClick={retry}>
              {t('settings.retry')}
            </button>
          )}
        </div>
      )}
      <ExecutablePreference kind="browser" api={api} />
    </fieldset>
  )
}

export function InterfaceSettingsPane({
  children,
  theme
}: {
  children: ReactNode
  theme: ReturnType<typeof useThemePreference>
}) {
  const { t } = useI18n()
  const { preference, selectPreference } = theme
  const themeTitleId = useId()
  const value = useSyncExternalStore(subscribe, read)
  return (
    <div className="prefs-pane interface-settings">
      <PreferenceGroup titleKey="settings.appearance.title" className="interface-appearance">
        <PreferenceRow titleKey="theme.section" titleId={themeTitleId}>
          <ElasticSegmentedControl
            labelledBy={themeTitleId}
            value={preference}
            onChange={selectPreference}
            options={[
              {
                value: 'light',
                label: t('theme.light'),
                icon: <SunIcon size={15} aria-hidden="true" />
              },
              {
                value: 'dark',
                label: t('theme.dark'),
                icon: <MoonIcon size={15} aria-hidden="true" />
              },
              {
                value: 'system',
                label: t('settings.look.system'),
                icon: <MonitorIcon size={15} aria-hidden="true" />
              }
            ]}
          />
        </PreferenceRow>
        <FontPreference value={value.font} change={(font) => change({ font })} />
        <FontSizeControl
          titleKey="settings.size"
          min={12}
          max={17}
          defaultValue={Number(defaults.size)}
          value={Number(value.size)}
          change={(size) => change({ size: String(size) })}
        />
      </PreferenceGroup>
      {children}
    </div>
  )
}

export function ContrastRow() {
  const { t } = useI18n()
  const { contrast } = useSyncExternalStore(subscribe, read)
  return (
    <PreferenceRow titleKey="settings.contrast">
      <label className="pref-range">
        <input
          aria-label={t('settings.contrast')}
          type="range"
          min={0}
          max={100}
          step={1}
          value={contrast}
          onChange={(e) => change({ contrast: e.target.valueAsNumber })}
        />
        <output>{contrast}%</output>
      </label>
    </PreferenceRow>
  )
}
