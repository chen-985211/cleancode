import { useMemo } from 'react'
import { FileSourceLines } from './FileSourceLines'
import type { SourceLineRange } from './workspaceSourceLocation'
import { workspaceFileLanguage } from './workspaceFileLanguage'
import { highlightWorkspaceFileLines } from './highlightWorkspaceFileLines'

export default function HighlightedSource({
  path,
  text,
  range
}: {
  readonly path: string
  readonly text: string
  readonly range?: SourceLineRange
}) {
  const language = workspaceFileLanguage(path)
  const tokens = useMemo(() => highlightWorkspaceFileLines(language, text), [language, text])
  return <FileSourceLines lines={tokens} language={language} range={range} />
}
