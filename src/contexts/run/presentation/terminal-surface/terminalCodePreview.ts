import type { TerminalFilePreview } from '../../application/dto/TerminalLink'

type Code = Extract<TerminalFilePreview, { kind: 'code' }>

// Only emit text nodes and syntax tokens. Terminal text and source never become markup.
export async function renderCodePreview(target: string, code: Code) {
  const panel = document.createElement('div')
  panel.className = 'terminal-code-preview'
  panel.setAttribute('role', 'tooltip')
  const label = document.createElement('strong')
  // The label clips long paths from the left. Keep the path itself in source order.
  const path = document.createElement('bdi')
  path.dir = 'ltr'
  path.textContent = target
  label.append(path)
  panel.append(label)
  const rows = code.text.split('\n').map((text, index) => {
    const row = document.createElement('div')
    const number = document.createElement('span')
    number.textContent = String(index + code.firstLine)
    if (index + code.firstLine === code.line) row.dataset.current = 'true'
    const source = document.createElement('code')
    source.textContent = text
    row.append(number, source)
    panel.append(row)
    return source
  })
  if (code.language !== 'plaintext') {
    const { highlightTerminalSource } = await import('./terminalSourceSyntax')
    highlightTerminalSource(code.language, code.text, rows)
  }
  return panel
}
