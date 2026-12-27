import { TerminalCommandIcon } from '../../../shared/components/TerminalCommandIcon'
import { useSyncExternalStore } from 'react'
import { SettingsTerminalPreview } from './SettingsTerminalPreview'
import { useI18n } from '../../../i18n/useI18n'
import {
  display,
  subscribeDisplay,
  terminalTypographyDefaults,
  updateDisplay
} from '../../../../contexts/run/presentation/terminal-surface/terminalDisplay'
import { FontPreference } from './FontPreference'
import {
  ResettableNumberRow,
  PreferenceSegments,
  PreferenceGroup,
  FontSizeControl,
  PreferenceToggle
} from './PreferenceRow'

export function TerminalDisplayPreferences() {
  const { t } = useI18n()
  const data = useSyncExternalStore(subscribeDisplay, display)
  return (
    <>
      <section
        className="pref-term-example settings-group-surface"
        aria-label={t('settings.term.previewTitle')}
      >
        <div>
          <TerminalCommandIcon size={16} aria-hidden="true" />
          <strong>{t('settings.term.previewTitle')}</strong>
        </div>
        <SettingsTerminalPreview blink={data.blink} />
      </section>
      <PreferenceGroup titleKey="settings.term.type">
        <FontPreference terminal value={data.font} change={(font) => updateDisplay({ font })} />
        <FontSizeControl
          titleKey="settings.term.size"
          min={11}
          max={22}
          value={data.size}
          defaultValue={terminalTypographyDefaults.size}
          change={(size) => updateDisplay({ size })}
        />
        {(
          [
            ['height', 1, 2, 0.01],
            ['spacing', -1, 3, 0.1]
          ] as const
        ).map(([key, min, max, step]) => {
          const title = t(`settings.term.${key}`)
          const unit = key === 'spacing' ? t('settings.unit.pixels') : undefined
          const change = (value: number) => updateDisplay({ [key]: value })
          return (
            <ResettableNumberRow
              key={key}
              titleKey={`settings.term.${key}`}
              value={data[key]}
              defaultValue={terminalTypographyDefaults[key]}
              unit={unit}
              change={change}
            >
              {(inputRef) => (
                <label className="pref-range">
                  <input
                    aria-label={title}
                    ref={inputRef}
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={data[key]}
                    onChange={(e) => change(e.currentTarget.valueAsNumber)}
                  />
                  <output>
                    {data[key]}
                    {unit && ' ' + unit}
                  </output>
                </label>
              )}
            </ResettableNumberRow>
          )
        })}
        <PreferenceToggle
          titleKey="settings.term.ligature"
          description={data.ligature ? t('settings.term.join') : undefined}
          checked={data.ligature}
          change={(ligature) => updateDisplay({ ligature })}
        />
      </PreferenceGroup>
      <PreferenceGroup titleKey="settings.term.pointer">
        <PreferenceSegments
          titleKey="settings.term.cursor"
          value={data.cursor}
          choices={(['block', 'bar', 'underline'] as const).map(
            (c) => [c, t(`settings.term.${c}`)] as const
          )}
          change={(cursor) => updateDisplay({ cursor })}
        />
        <PreferenceToggle
          titleKey="settings.term.blink"
          checked={data.blink}
          change={(blink) => updateDisplay({ blink })}
        />
      </PreferenceGroup>
    </>
  )
}
