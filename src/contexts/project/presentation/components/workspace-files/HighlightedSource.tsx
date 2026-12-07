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
const codeSeparators = /^[\s()[\]{}.,;:?!&|=<>+*/%^~\\-]+$/u

function tokenClass(classes: string, text: string) {
  // Some grammars leave separators as text directly inside the source or tag.
  if ((!classes || classes === 'hljs-tag') && text.trim() && codeSeparators.test(text))
    return 'hljs-punctuation'
  if (classes.includes('hljs-literal') && /^(true|false)$/i.test(text))
    return classes + ' workspace-file-boolean'
  return classes
}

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
        if (!part) return
        const line = lines[lines.length - 1]
        const className = tokenClass(classes, part)
        line.push(
          className ? (
            <span key={line.length} className={className}>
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
  const name = path.split('/').at(-1)!.toLowerCase()
  const extension = name.split('.').at(-1)!
  const language = Object.hasOwn(extensions, extension) ? extensions[extension] : extension
  const tokens = useMemo(() => {
    return highlighter.registered(language)
      ? sourceLines(highlighter.highlight(language, text).children)
      : text.split('\n')
  }, [language, text])
  return <FileSourceLines lines={tokens} language={language} />
}
