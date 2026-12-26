import { ThemeOption } from './ThemeSettingsRoot'
import { TerminalCommandIcon } from '../../../shared/components/TerminalCommandIcon'
import { useDesktopPreferences } from './useDesktopPreferences'
import { useId, useLayoutEffect, useSyncExternalStore } from 'react'
import { useI18n } from '../../../i18n/useI18n'
import { localeDefinitions, supportedLocales } from '../../../i18n/locale'
import { setMotionLevel } from '../../../shared/motion/motionPreference'
import { useThemePreference } from './useThemePreference'
import {
  PreferenceToggle,
  PreferenceGroup,
  PreferenceSegments,
  FontSizeControl,
  PreferenceRow,
  PreferenceSelect
} from './PreferenceRow'
// The v1 storage format uses 50–150. Keep that offset at the storage boundary.
const contrastOffset = 50
const defaults = { density: 'standard', size: '14', motion: 'standard', contrast: 35 }
let state = load()
function load() {
  try {
    const data = JSON.parse(localStorage.getItem('cleancode.interface.v1') ?? '{}')
    return {
      density: ['standard', 'compact', 'roomy'].includes(data.density)
        ? String(data.density)
        : defaults.density,
      size: ['12', '13', '14', '15', '16', '17'].includes(data.size)
        ? String(data.size)
        : defaults.size,
      motion: ['standard', 'reduced', 'off'].includes(data.motion)
        ? String(data.motion)
        : defaults.motion,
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
  try {
    localStorage.setItem(
      'cleancode.interface.v1',
      JSON.stringify({ ...state, contrast: state.contrast + contrastOffset })
    )
  } catch {
    /* Session-only preferences. */
  }
  listeners.forEach((fn) => fn())
}
const read = () => state
export function InterfacePreferences() {
  const value = useSyncExternalStore(subscribe, read)
  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--ui-step', Number(value.size) - 14 + 'px')
    root.style.setProperty(
      '--ui-gap',
      (value.density === 'roomy' ? 18 : value.density === 'compact' ? 8 : 13) + 'px'
    )
    root.style.setProperty('--canvas-contrast-offset', String(value.contrast - defaults.contrast))
    root.dataset.motion = value.motion
    setMotionLevel(value.motion)
  }, [value])
  return null
}
export function GeneralSettingsPane() {
  const { data, update, failed, pending, available } = useDesktopPreferences()
  const { locale, selectLocale, t } = useI18n()
  return (
    <div className="prefs-pane">
      <header>
        <h2>{t('settings.general.title')}</h2>
      </header>
      <PreferenceGroup title={t('settings.general.usage')}>
        <PreferenceSelect
          title={t('settings.language')}
          description={t('settings.general.languageHint')}
          value={locale}
          change={selectLocale}
          choices={supportedLocales.map((id) => [id, t(localeDefinitions[id].labelKey)] as const)}
        />
      </PreferenceGroup>
      {available ? (
        <>
          <PreferenceGroup title={t('settings.general.window')} disabled={pending}>
            <PreferenceToggle
              title={t('settings.background')}
              description={t('settings.trayHint')}
              checked={data.background}
              change={(background) => void update({ background })}
            />
            <PreferenceToggle
              title={t('settings.awake')}
              description={t('settings.awakeHint')}
              checked={data.awake}
              change={(awake) => void update({ awake })}
            />
          </PreferenceGroup>
          <PreferenceGroup title={t('settings.general.links')} disabled={pending}>
            <PreferenceSelect
              title={t('settings.browser')}
              description={t('settings.browserHint')}
              value={data.browser}
              change={(browser) => void update({ browser })}
              choices={[
                ['system', t('settings.defaultBrowser')],
                ['chrome', t('settings.browser.chrome')],
                ['firefox', t('settings.browser.firefox')],
                ...(/Mac/.test(navigator.platform)
                  ? [['safari', t('settings.browser.safari')] as const]
                  : [])
              ]}
            />
          </PreferenceGroup>
        </>
      ) : (
        <small>{t('settings.desktopOnly')}</small>
      )}
      {failed && <p role="alert">{t('settings.saveError')}</p>}
    </div>
  )
}
export function AppearanceSettingsPane() {
  const { t } = useI18n()
  const { preference, selectPreference } = useThemePreference()
  const themeTitleId = useId()
  const value = useSyncExternalStore(subscribe, read)
  return (
    <div className="prefs-pane">
      <header>
        <h2>{t('settings.appearance.title')}</h2>
      </header>
      <div className="settings-group-surface pref-themes">
        <PreferenceRow title={t('theme.section')} titleId={themeTitleId}>
          <div
            className="theme-settings-options__grid"
            role="radiogroup"
            aria-labelledby={themeTitleId}
          >
            {(['light', 'dark', 'system'] as const).map((option) => (
              <ThemeOption
                key={option}
                name="appearance-theme"
                option={option}
                selected={option === preference}
                label={option === 'system' ? t('settings.look.system') : t(`theme.${option}`)}
                onSelect={selectPreference}
              />
            ))}
          </div>
        </PreferenceRow>
      </div>
      <PreferenceGroup title={t('settings.look.display')}>
        <PreferenceSegments
          title={t('settings.density')}
          description={t('settings.look.densityHint')}
          value={value.density}
          change={(density) => change({ density })}
          choices={[
            ['standard', t('settings.standard')],
            ['compact', t('settings.compact')],
            ['roomy', t('settings.roomy')]
          ]}
        />
        <FontSizeControl
          title={t('settings.size')}
          min={12}
          max={17}
          value={Number(value.size)}
          change={(size) => change({ size: String(size) })}
        />
        <PreferenceSegments
          title={t('settings.motion')}
          value={value.motion}
          change={(motion) => change({ motion })}
          choices={[
            ['standard', t('settings.standard')],
            ['reduced', t('settings.reduced')],
            ['off', t('settings.off')]
          ]}
        />
      </PreferenceGroup>
    </div>
  )
}
export function ContrastRow() {
  const { t } = useI18n()
  const { contrast } = useSyncExternalStore(subscribe, read)
  return (
    <>
      <div className="pref-canvas-preview" role="img" aria-label={t('settings.canvas.preview')}>
        <div className="pref-canvas-nodes" aria-hidden="true">
          {(['api', 'web', 'tests'] as const).map((node, index) => (
            <div key={node}>
              <strong>
                <TerminalCommandIcon size={15} aria-hidden="true" />
                {t(`settings.canvas.${node}`)}
              </strong>
              <code>{['pnpm api', 'pnpm dev', 'pnpm test'][index]}</code>
            </div>
          ))}
        </div>
        <span>{t('settings.canvas.example')}</span>
      </div>
      <PreferenceGroup title={t('settings.canvas.background')}>
        <PreferenceRow title={t('settings.contrast')}>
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
      </PreferenceGroup>
    </>
  )
}
