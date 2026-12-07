import { useMemo, type ReactNode } from 'react'
import { common, createLowlight } from 'lowlight'
import { FileSourceLines } from './FileSourceLines'

const highlighter = createLowlight(common)
const extensions: Record<string, string> = {
  mjs: 'js',
  cjs: 'js',
  jsx: 'js',
  mts: 'ts',
  cts: 'ts',
  tsx: 'ts',
  zsh: 'bash',
  svg: 'xml'
}
type SyntaxNode = ReturnType<typeof highlighter.highlight>['children'][number]

function sourceLines(nodes: readonly SyntaxNode[]): ReactNode[][] {
  const lines: ReactNode[][] = [[]]
  function append(node: SyntaxNode, classes: string) {
    if (node.type === 'element') {
      const names = node.properties.className
      const next = Array.isArray(names) ? [classes, ...names].join(' ').trim() : classes
      node.children.forEach((child) => append(child, next))
    } else if (node.type === 'text') {
      node.value.split('\n').forEach((part, index) => {
        if (index) lines.push([])
        const line = lines[lines.length - 1]
        if (part)
          line.push(
            classes ? (
              <span key={line.length} className={classes}>
                {part}
              </span>
            ) : (
              part
            )
          )
      })
    }
  }
  nodes.forEach((node) => append(node, ''))
  return lines
}

export default function HighlightedSource({
  path,
  text
}: {
  readonly path: string
  readonly text: string
}) {
  const tokens = useMemo(() => {
    const name = path.split('/').at(-1)!.toLowerCase()
    const extension = name.split('.').at(-1)!
    const language = Object.hasOwn(extensions, extension) ? extensions[extension] : extension
    return highlighter.registered(language)
      ? sourceLines(highlighter.highlight(language, text).children)
      : text.split('\n')
  }, [path, text])
  return <FileSourceLines lines={tokens} />
}
