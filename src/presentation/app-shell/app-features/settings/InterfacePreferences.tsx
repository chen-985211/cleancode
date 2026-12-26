import { useLayoutEffect, useSyncExternalStore } from 'react'
import { useI18n } from '../../../i18n/useI18n'
import { localeDefinitions, supportedLocales } from '../../../i18n/locale'
import { setMotionLevel } from '../../../shared/motion/motionPreference'
import { useThemePreference } from './useThemePreference'
import { PreferenceRow, PreferenceSelect } from './PreferenceRow'
const defaults = { density: 'standard', size: '14', motion: 'standard', contrast: 100 }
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
          ? Number(data.contrast)
          : 100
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
    localStorage.setItem('cleancode.interface.v1', JSON.stringify(state))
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
    root.style.setProperty('--canvas-contrast', Math.abs(value.contrast - 100) * 0.32 + '%')
    root.dataset.canvasTone = value.contrast > 100 ? 'strong' : 'soft'
    root.dataset.motion = value.motion
    setMotionLevel(value.motion)
  }, [value])
  return null
}
export function GeneralSettingsPane() {
  const { locale, selectLocale, t } = useI18n()
  return (
    <div className="prefs-pane">
      <header>
        <h2>{t('settings.general.title')}</h2>
      </header>
      <div className="settings-group-surface">
        <PreferenceSelect
          title={t('settings.language')}
          value={locale}
          change={selectLocale}
          choices={supportedLocales.map((id) => [id, t(localeDefinitions[id].labelKey)] as const)}
        />
      </div>
    </div>
  )
}
export function AppearanceSettingsPane() {
  const { t } = useI18n()
  const { preference, selectPreference } = useThemePreference()
  const value = useSyncExternalStore(subscribe, read)
  return (
    <div className="prefs-pane">
      <header>
        <h2>{t('settings.appearance.title')}</h2>
      </header>
      <div className="settings-group-surface">
        <PreferenceSelect
          title={t('theme.section')}
          value={preference}
          choices={[
            ['system', t('theme.system')],
            ['light', t('theme.light')],
            ['dark', t('theme.dark')]
          ]}
          change={selectPreference}
        />
        <PreferenceSelect
          title={t('settings.density')}
          value={value.density}
          change={(density) => change({ density })}
          choices={[
            ['compact', t('settings.compact')],
            ['standard', t('settings.standard')],
            ['roomy', t('settings.roomy')]
          ]}
        />
        <PreferenceSelect
          title={t('settings.size')}
          value={value.size}
          change={(size) => change({ size })}
          choices={['12', '13', '14', '15', '16', '17'].map((v) => [v, v + ' px'] as const)}
        />
        <PreferenceSelect
          title={t('settings.motion')}
          value={value.motion}
          change={(motion) => change({ motion })}
          choices={[
            ['standard', t('settings.standard')],
            ['reduced', t('settings.reduced')],
            ['off', t('settings.off')]
          ]}
        />
      </div>
    </div>
  )
}
export function ContrastRow() {
  const { t } = useI18n()
  const { contrast } = useSyncExternalStore(subscribe, read)
  return (
    <div className="settings-group-surface">
      <PreferenceRow title={t('settings.contrast')}>
        <label className="pref-range">
          <input
            aria-label={t('settings.contrast')}
            type="range"
            min={50}
            max={150}
            value={contrast}
            onChange={(e) => change({ contrast: e.target.valueAsNumber })}
          />
          <output>{contrast}%</output>
        </label>
      </PreferenceRow>
    </div>
  )
}
