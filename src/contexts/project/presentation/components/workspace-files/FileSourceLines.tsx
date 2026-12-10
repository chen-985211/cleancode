import { Fragment, type ReactNode } from 'react'

export function FileSourceLines({
  lines,
  language
}: {
  readonly lines: readonly ReactNode[]
  readonly language?: string
}) {
  return (
    <pre
      className="workspace-file-code workspace-file-code--wrapped workspace-file-syntax"
      data-language={language}
    >
      <code>
        {lines.map((line, index) => (
          <Fragment key={index}>
            <span className="workspace-file-line">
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
