import type { Terminal } from '@xterm/xterm'

/** The model owns theme queries even while this surface owns other terminal replies. */
export function installTerminalThemeQueries(terminal: Terminal): (input: string) => boolean {
  const pendingReplies = new Set<string>()
  for (const code of [10, 11]) {
    terminal.parser.registerOscHandler(code, (data) => {
      if (data === '?') return true
      if (!data.includes('?')) return false
      // A compound request may also set a color or query the cursor. Let xterm process
      // those operands and consume only its synchronous foreground/background replies.
      for (const [index, field] of data.split(';', 12 - code).entries()) {
        if (field === '?') pendingReplies.add(`\x1b]${code + index};rgb:`)
      }
      queueMicrotask(() => pendingReplies.clear())
      return false
    })
  }
  terminal.parser.registerCsiHandler(
    { prefix: '?', intermediates: '$', final: 'p' },
    (params) => params[0] === 2031
  )
  terminal.parser.registerCsiHandler({ prefix: '?', final: 'n' }, (params) => params[0] === 996)
  return (input) => {
    for (const prefix of pendingReplies) {
      if (input.startsWith(prefix)) {
        pendingReplies.delete(prefix)
        return true
      }
    }
    return false
  }
}
