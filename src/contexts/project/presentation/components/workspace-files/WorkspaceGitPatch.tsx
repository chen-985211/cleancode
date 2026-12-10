import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import { highlightWorkspaceFileLines } from './highlightWorkspaceFileLines'
import { workspaceFileLanguage } from './workspaceFileLanguage'
import { workspaceGitPatchLines, type PatchLine } from './workspaceGitPatchLines'

const pageSize = 200
const highlightLimit = 65536

function highlightLines(lines: readonly PatchLine[], language: string) {
  const tokens = new Map<PatchLine, ReactNode>()
  for (const change of ['delete', 'add'] as const) {
    if (change === 'delete' && !lines.some((line) => line.change === 'delete')) continue
    const side = lines.filter((line) => line.change === 'context' || line.change === change)
    const text = side.map((line) => line.text).join('\n')
    if (text.length > highlightLimit) continue
    const highlighted = highlightWorkspaceFileLines(language, text)
    side.forEach((line, index) => {
      if (change === 'add' || line.change === 'delete') tokens.set(line, highlighted[index])
    })
  }
  return tokens
}

function DiffLine({ line, content }: { readonly line: PatchLine; readonly content: ReactNode }) {
  const { t } = useI18n()
  return (
    <div className="workspace-git-diff__row" data-change={line.change}>
      <span className="workspace-git-diff__number">{line.number}</span>
      <span className="workspace-git-diff__marker">
        {line.change !== 'context' && (
          <>
            <span aria-hidden="true">
              {line.parentMarkers ?? (line.change === 'add' ? '+' : '−')}
            </span>
            <span className="sr-only">
              {t(line.change === 'add' ? 'workspaceGit.added' : 'workspaceGit.deleted')}
            </span>
          </>
        )}
      </span>
      <code>{line.text ? (content ?? line.text) : ' '}</code>
      {line.noNewline && (
        <span className="workspace-git-diff__newline">{t('workspaceGit.noNewline')}</span>
      )}
    </div>
  )
}

const DiffPage = memo(function DiffPage({
  lines,
  detailed,
  language,
  tokens
}: {
  readonly lines: readonly PatchLine[]
  readonly detailed: boolean
  readonly language: string
  readonly tokens: ReadonlyMap<PatchLine, ReactNode> | null
}) {
  const colors = useMemo(
    () => (detailed ? (tokens ?? highlightLines(lines, language)) : null),
    [lines, detailed, language, tokens]
  )
  if (!colors) {
    // Keep the entire file searchable and preserve wrapped line heights off screen.
    return (
      <div className="workspace-git-diff__row">
        <code>{lines.map((line) => line.text || ' ').join('\n')}</code>
      </div>
    )
  }
  return lines.map((line, index) => <DiffLine key={index} line={line} content={colors.get(line)} />)
})

export default function WorkspaceGitPatch({
  text,
  path
}: {
  readonly text: string
  readonly path: string
}) {
  const { t } = useI18n()
  const lines = useMemo(() => workspaceGitPatchLines(text), [text])
  const pages = useMemo(() => {
    const result = []
    for (let i = 0; i < lines.length; i += pageSize) result.push(lines.slice(i, i + pageSize))
    return result
  }, [lines])
  const firstChangePage = useMemo(
    () => Math.floor(lines.findIndex((line) => line.change !== 'context') / pageSize),
    [lines]
  )
  const language = workspaceFileLanguage(path)
  const tokens = useMemo(
    () => (text.length <= highlightLimit ? highlightLines(lines, language) : null),
    [lines, language, text.length]
  )
  const source = useRef<HTMLDivElement>(null)
  const positioned = useRef(false)
  const [visiblePages, setVisiblePages] = useState<ReadonlySet<number>>(() => new Set())

  useEffect(() => {
    const body = source.current
    if (!body || pages.length < 2 || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        setVisiblePages((current) => {
          const next = new Set(current)
          for (const entry of entries) {
            const index = Number((entry.target as HTMLElement).dataset.page)
            if (entry.isIntersecting) next.add(index)
            else next.delete(index)
          }
          return next
        })
      },
      { root: body.closest('[role="tabpanel"]'), rootMargin: '400px 0px' }
    )
    for (const page of body.children) observer.observe(page)
    return () => observer.disconnect()
  }, [pages.length])

  useLayoutEffect(() => {
    if (positioned.current) return
    const pane = source.current?.closest<HTMLElement>('[role="tabpanel"]')
    const change = source.current?.querySelector<HTMLElement>(
      '[data-change="delete"], [data-change="add"]'
    )
    if (!pane || !change) return
    const reveal = () => {
      if (!pane.clientHeight) return
      const offset = change.getBoundingClientRect().top - pane.getBoundingClientRect().top
      if (offset < 0 || offset + change.offsetHeight > pane.clientHeight)
        pane.scrollTop += offset - pane.clientHeight / 2
      positioned.current = true
    }
    reveal()
    if (positioned.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      reveal()
      if (positioned.current) observer.disconnect()
    })
    observer.observe(pane)
    return () => observer.disconnect()
  }, [lines])

  if (!lines.length)
    return <p className="workspace-files__notice">{t('workspaceGit.noLineChanges')}</p>
  return (
    <div ref={source} className="workspace-file-syntax" data-language={language}>
      {pages.map((page, index) => (
        <div key={index} data-page={index}>
          <DiffPage
            lines={page}
            language={language}
            tokens={tokens}
            detailed={
              index === 0 ||
              index === firstChangePage ||
              visiblePages.has(index) ||
              typeof IntersectionObserver === 'undefined'
            }
          />
        </div>
      ))}
    </div>
  )
}
