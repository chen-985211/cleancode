import { useMemo } from 'react'
import { FileSourceLines } from './FileSourceLines'
import { workspaceFileLanguage } from './workspaceFileLanguage'
import { highlightWorkspaceFileLines } from './highlightWorkspaceFileLines'

export default function HighlightedSource({
  path,
  text
}: {
  readonly path: string
  readonly text: string
}) {
  const language = workspaceFileLanguage(path)
  const tokens = useMemo(() => highlightWorkspaceFileLines(language, text), [language, text])
  return <FileSourceLines lines={tokens} language={language} />
}
