import { Terminal } from '@xterm/xterm'
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode
} from 'react'
import { useI18n } from '../../../i18n/useI18n'
import {
  display,
  displayOptions,
  watchTerminalDisplay
} from '../../../../contexts/run/presentation/terminal-surface/terminalDisplay'
import {
  readCanonicalTerminalTheme,
  readTerminalSourceTheme
} from '../../../../contexts/run/presentation/terminal-surface/terminalTheme'

interface Sample {
  term: Terminal
  message: string
}

const PreviewContext = createContext<((el: HTMLElement, message: string) => Terminal) | null>(null)

// The scope stays mounted across category changes and ends with the settings surface.
export function TerminalPreviewScope({ children }: { children: ReactNode }) {
  const sample = useRef<Sample | null>(null)
  const attach = useCallback((el: HTMLElement, message: string) => {
    const previous = sample.current
    if (previous?.message === message && previous.term.element) {
      el.append(previous.term.element)
      previous.term.options.theme = readCanonicalTerminalTheme(readTerminalSourceTheme())
      return previous.term
    }
    previous?.term.dispose()
    const term = createSample(el, message)
    sample.current = { term, message }
    return term
  }, [])
  useEffect(
    () => () => {
      sample.current?.term.dispose()
      sample.current = null
    },
    []
  )
  return <PreviewContext value={attach}>{children}</PreviewContext>
}

function createSample(el: HTMLElement, message: string) {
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
  // An alternate screen initializes the sample cursor without stealing keyboard focus.
  term.write(
    '\x1b[?1049h\x1b[36m~/cleancode\x1b[0m  \x1b[32mmain\x1b[0m\r\n$ pnpm test\r\n\x1b[32m✓ ' +
      message +
      '\x1b[0m\r\na=>b -> c!==d\r\n$ '
  )
  return term
}

export const SettingsTerminalPreview = memo(function SettingsTerminalPreview({
  blink
}: {
  blink: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const attach = useContext(PreviewContext)
  const { t } = useI18n()
  const message = t('settings.term.sample')

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !document.fonts) return
    const term = attach ? attach(el, message) : createSample(el, message)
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

    return () => {
      theme.disconnect()
      stop()
      if (attach) {
        term.clearSelection()
        term.element?.remove()
      } else term.dispose()
    }
  }, [attach, message])
  return <div className="pref-xterm" data-blink={blink} ref={ref} aria-label={message} />
})
