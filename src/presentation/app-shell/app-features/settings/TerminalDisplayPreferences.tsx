import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { useI18n } from '../../../i18n/useI18n'
import {
  display,
  displayOptions,
  fonts,
  subscribeDisplay,
  updateDisplay,
  watchTerminalDisplay
} from '../../../../contexts/run/presentation/terminal-surface/terminalDisplay'
import {
  readCanonicalTerminalTheme,
  readTerminalSourceTheme
} from '../../../../contexts/run/presentation/terminal-surface/terminalTheme'
import { PreferenceRow, PreferenceSelect, PreferenceToggle } from './PreferenceRow'

export function TerminalDisplayPreferences() {
  const { t } = useI18n()
  const data = useSyncExternalStore(subscribeDisplay, display)
  return (
    <>
      <div className="settings-group-surface">
        <PreferenceToggle
          title={t('settings.term.preview')}
          checked={data.preview}
          change={(preview) => updateDisplay({ preview })}
        />
        {data.preview && <Preview />}
        <PreferenceSelect
          title={t('settings.term.font')}
          value={data.font}
          choices={fonts.map((f) => [f, f === 'system' ? t('settings.term.system') : f] as const)}
          change={(font) => updateDisplay({ font })}
        />
        {(
          [
            ['size', 11, 22, 1],
            ['height', 1, 2, 0.01],
            ['spacing', -1, 3, 0.1]
          ] as const
        ).map(([key, min, max, step]) => {
          const title = t(`settings.term.${key}`)
          return (
            <PreferenceRow title={title} key={key}>
              <label className="pref-range">
                <input
                  aria-label={title}
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={data[key]}
                  onChange={(e) => updateDisplay({ [key]: e.currentTarget.valueAsNumber })}
                />
                <output>{data[key]}</output>
              </label>
            </PreferenceRow>
          )
        })}
        <PreferenceToggle
          title={t('settings.term.ligature')}
          description={t('settings.term.join')}
          checked={data.ligature}
          change={(ligature) => updateDisplay({ ligature })}
        />
        <PreferenceSelect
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
      </div>
    </>
  )
}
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
      cursorInactiveStyle: 'none'
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    const adjust = () => {
      fit.fit()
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
    term.write('\x1b[?1049h$ git status\r\n✓ ' + message + '  a => b  ->  c !== d\r\n$ ')
    return () => {
      observer.disconnect()
      theme.disconnect()
      stop()
      term.dispose()
    }
  }, [message])
  return <div className="pref-xterm" data-blink={display().blink} ref={ref} aria-label={message} />
}
