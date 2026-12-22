import { common, createLowlight } from 'lowlight'

const syntax = createLowlight(common)
type Token = ReturnType<typeof syntax.highlight>['children'][number]

export function highlightTerminalSource(language: string, text: string, rows: HTMLElement[]) {
  if (!syntax.registered(language)) return
  const tokens = syntax.highlight(language, text)
  rows.forEach((row) => row.replaceChildren())
  let index = 0
  function visit(node: Token, classes: string) {
    if (node.type === 'element') {
      const names = node.properties.className
      const childClasses = Array.isArray(names) ? names.join(' ') : classes
      node.children.forEach((child) => visit(child, childClasses))
    } else if (node.type === 'text') {
      node.value.split('\n').forEach((part, i) => {
        if (i) index++
        if (!part) return
        const span = document.createElement('span')
        span.className = classes
        span.textContent = part
        rows[index]?.append(span)
      })
    }
  }
  tokens.children.forEach((token) => visit(token, ''))
}
