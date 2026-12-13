import { Fragment, type ReactNode } from 'react'
import type { SourceLineRange } from './workspaceSourceLocation'

function sourceMark(line: number, range?: SourceLineRange) {
  if (!range || line < range.line || line > range.endLine) return undefined
  return line === range.line ? 'start' : 'inside'
}

export function FileSourceLines({
  lines,
  language,
  range
}: {
  readonly lines: readonly ReactNode[]
  readonly language?: string
  readonly range?: SourceLineRange
}) {
  return (
    <pre
      className="workspace-file-code workspace-file-code--wrapped workspace-file-syntax"
      data-language={language}
    >
      <code>
        {lines.map((line, index) => (
          <Fragment key={index}>
            <span className="workspace-file-line" data-source-line={sourceMark(index + 1, range)}>
              <span data-line={index + 1} aria-hidden="true" />
              <span className="workspace-file-line__text">{line}</span>
            </span>
            {index < lines.length - 1 ? '\n' : null}
          </Fragment>
        ))}
      </code>
    </pre>
  )
}
