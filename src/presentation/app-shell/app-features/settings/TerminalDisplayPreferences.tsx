import { TerminalCommandIcon } from '../../../shared/components/TerminalCommandIcon'
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { Terminal } from '@xterm/xterm'
import { useI18n } from '../../../i18n/useI18n'
import {
  display,
  displayOptions,
  subscribeDisplay,
  terminalTypographyDefaults,
  updateDisplay,
  watchTerminalDisplay
} from '../../../../contexts/run/presentation/terminal-surface/terminalDisplay'
import {
  terminalFontMenu,
  type TerminalFont
} from '../../../../contexts/run/presentation/terminal-surface/terminalFonts'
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

function readFontMenu() {
  const context = document.fonts && document.createElement('canvas').getContext('2d')
  // A missing local face renders with the fallback, which differs for the two probes.
  return terminalFontMenu((name) => {
    if (!context) return false
    const width = (fallback: string) => {
      context.font = `600 32px "${name}", ${fallback}`
      return context.measureText('MWil01@').width
    }
    return width('serif') === width('sans-serif')
  })
}

export function TerminalDisplayPreferences() {
  const { t } = useI18n()
  const data = useSyncExternalStore(subscribeDisplay, display)
  const { defaultName, choices } = useMemo(() => readFontMenu(), [])
  const fontChoices: [TerminalFont, string][] = [
    [
      'system',
      defaultName
        ? t('settings.term.defaultFont', { name: defaultName })
        : t('settings.term.system')
    ]
  ]
  if (data.font !== 'system' && !choices.includes(data.font)) {
    fontChoices.push([data.font, t('settings.term.missingFont', { name: data.font })])
  }
  for (const font of choices) fontChoices.push([font, font])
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
        <Preview />
      </section>
      <PreferenceGroup title={t('settings.term.type')}>
        <PreferenceSelect
          title={t('settings.term.font')}
          menuAlign="end"
          value={data.font}
          choices={fontChoices}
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

function Preview() {
  const ref = useRef<HTMLDivElement>(null)
  const { t } = useI18n()
  const message = t('settings.term.sample')
  useEffect(() => {
    const el = ref.current
    if (!el || !document.fonts) return
    const term = new Terminal({
      ...displayOptions(),
      theme: readCanonicalTerminalTheme(readTerminalSourceTheme()),
      fontWeight: 600,
      disableStdin: true,
      allowProposedApi: true,
      scrollback: 0,
      // Fit the path and leave room for extra tracking on joined operators in xterm's DOM renderer.
      cols: 17,
      rows: 5,
      cursorInactiveStyle: 'none'
    })
    // Leave wheel events to the preview scroller instead of sending alternate-screen arrow keys.
    term.attachCustomWheelEventHandler(() => false)
    term.open(el)
    const syncCursor = () => {
      // The preview owns the blink cycle so focusing it doesn't change the caret.
      term.options.cursorBlink = false
      term.options.cursorInactiveStyle = display().cursor
    }
    const stop = watchTerminalDisplay(term, syncCursor)
    syncCursor()
    const theme = new MutationObserver(() => {
      term.options.theme = readCanonicalTerminalTheme(readTerminalSourceTheme())
    })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    // An alternate screen initializes the sample cursor without stealing keyboard focus.
    term.write(
      '\x1b[?1049h\x1b[36m~/cleancode\x1b[0m  \x1b[32mmain\x1b[0m\r\n$ pnpm test\r\n\x1b[32m✓ ' +
        message +
        '\x1b[0m\r\na=>b -> c!==d\r\n$ '
    )
    return () => {
      theme.disconnect()
      stop()
      term.dispose()
    }
  }, [message])
  return <div className="pref-xterm" data-blink={display().blink} ref={ref} aria-label={message} />
}
