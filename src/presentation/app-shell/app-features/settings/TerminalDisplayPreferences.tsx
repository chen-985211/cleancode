import { TerminalCommandIcon } from '../../../shared/components/TerminalCommandIcon'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { useI18n } from '../../../i18n/useI18n'
import {
  display,
  displayOptions,
  fonts,
  subscribeDisplay,
  terminalTypographyDefaults,
  updateDisplay,
  watchTerminalDisplay
} from '../../../../contexts/run/presentation/terminal-surface/terminalDisplay'
import {
  readCanonicalTerminalTheme,
  readTerminalSourceTheme
} from '../../../../contexts/run/presentation/terminal-surface/terminalTheme'
import {
  ResettableNumberRow,
  PreferenceSelect,
  PreferenceSegments,
  PreferenceGroup,
  FontSizeControl,
  PreferenceToggle
} from './PreferenceRow'

export function TerminalDisplayPreferences({ shell }: { shell: string }) {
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
          <span>{shell}</span>
        </div>
        <Preview />
      </section>
      <PreferenceGroup title={t('settings.term.type')}>
        <PreferenceSelect
          title={t('settings.term.font')}
          value={data.font}
          choices={fonts.map((f) => [f, f === 'system' ? t('settings.term.system') : f] as const)}
          change={(font) => updateDisplay({ font })}
        />
        <FontSizeControl
          title={t('settings.term.size')}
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
              title={title}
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
          title={t('settings.term.ligature')}
          description={data.ligature ? t('settings.term.join') : undefined}
          checked={data.ligature}
          change={(ligature) => updateDisplay({ ligature })}
        />
      </PreferenceGroup>
      <PreferenceGroup title={t('settings.term.pointer')}>
        <PreferenceSegments
          title={t('settings.term.cursor')}
          value={data.cursor}
          choices={(['block', 'bar', 'underline'] as const).map(
            (c) => [c, t(`settings.term.${c}`)] as const
          )}
          change={(cursor) => updateDisplay({ cursor })}
        />
        <PreferenceToggle
          title={t('settings.term.blink')}
          checked={data.blink}
          change={(blink) => updateDisplay({ blink })}
        />
      </PreferenceGroup>
    </>
  )
}

const previewRows = 5

function Preview() {
  const ref = useRef<HTMLDivElement>(null)
  const { t } = useI18n()
  const message = t('settings.term.sample')
  useEffect(() => {
    const el = ref.current
    if (!el || !document.fonts || !window.ResizeObserver) return
    const term = new Terminal({
      ...displayOptions(),
      theme: readCanonicalTerminalTheme(readTerminalSourceTheme()),
      fontWeight: 600,
      disableStdin: true,
      allowProposedApi: true,
      scrollback: 0,
      rows: previewRows,
      cursorInactiveStyle: 'none'
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    const adjust = () => {
      // A new font can be measured before the preview grows. Fitting rows then drops the first lines.
      const cols = fit.proposeDimensions()?.cols
      if (cols && cols !== term.cols) term.resize(cols, previewRows)
      term.options.cursorInactiveStyle = display().cursor
    }
    const stop = watchTerminalDisplay(term, adjust)
    adjust()
    const observer = new ResizeObserver(adjust)
    observer.observe(el)
    const theme = new MutationObserver(() => {
      term.options.theme = readCanonicalTerminalTheme(readTerminalSourceTheme())
    })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    // An alternate screen initializes the sample cursor without stealing keyboard focus.
    term.write(
      '\x1b[?1049h\x1b[36m~/cleancode\x1b[0m  \x1b[32mmain\x1b[0m\r\n$ pnpm test\r\n\x1b[32m✓ ' +
        message +
        '\x1b[0m\r\na => b  ->  c !== d\r\n$ '
    )
    return () => {
      observer.disconnect()
      theme.disconnect()
      stop()
      term.dispose()
    }
  }, [message])
  return (
    <div
      className="pref-xterm"
      style={{
        height: Math.max(136, Math.ceil(display().size * display().height * 1.3) * previewRows + 28)
      }}
      data-blink={display().blink}
      ref={ref}
      aria-label={message}
    />
  )
}
