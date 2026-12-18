import { Fragment, memo, useMemo, useState } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { WorkbenchIcon } from '../../../presentation/shared/components/WorkbenchIcons'
import type { reviewImports } from '../application/diagramReview'

type Scan = Awaited<ReturnType<typeof reviewImports>>
type Filter = 'extra' | 'drawn' | 'skipped'

// Keep enough parent directories to distinguish files such as api/index.ts
// and ui/index.ts, even when the other file is in a different filter.
function shortNames(files: Set<string>) {
  const names = new Map<string, string>()
  const paths = [...files]
  for (const path of paths) {
    const parts = path.split('/')
    let name = parts.pop()!
    while (
      parts.length &&
      paths.some((other) => other !== path && (other === name || other.endsWith('/' + name)))
    ) {
      name = parts.pop() + '/' + name
    }
    names.set(path, name)
  }
  return names
}

export const DiagramImportResults = memo(function DiagramImportResults({
  files,
  scan
}: {
  files: Set<string>
  scan: Scan
}) {
  const { t } = useI18n()
  const { relations, failed } = scan
  const names = useMemo(() => shortNames(files), [files])
  const drawn = relations.filter((relation) => relation.drawn).length
  const counts = { extra: relations.length - drawn, drawn, skipped: failed.length }
  const filters = (['extra', 'drawn', 'skipped'] as const).filter((key) => counts[key])
  const [filter, setFilter] = useState<Filter>(filters[0] ?? 'extra')
  const [full, setFull] = useState(false)
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const matches = (path: string) => path.toLowerCase().includes(query)
  const groups = new Map<string, string[]>()
  const skipped = filter === 'skipped'
  if (skipped) {
    for (const path of failed) if (matches(path)) groups.set(path, [])
  } else {
    for (const { from, to, drawn } of relations) {
      if (drawn !== (filter === 'drawn') || !(matches(from) || matches(to))) continue
      const targets = groups.get(from) ?? []
      targets.push(to)
      groups.set(from, targets)
    }
  }
  function choose(key: Filter) {
    setFilter(key)
    setSearch('')
  }
  const file = (path: string) => (
    <span title={path} className="diagram-review-file">
      {full
        ? path.split('/').map((part, i) => (
            <Fragment key={i}>
              {i > 0 && (
                <>
                  /<wbr />
                </>
              )}
              {part}
            </Fragment>
          ))
        : names.get(path)}
    </span>
  )
  return (
    <>
      <div role="status">
        {t('canvas.diagram.reviewSummary', {
          files: files.size - failed.length,
          count: relations.length
        })}
      </div>
      {filters.length > 1 && (
        <div
          className="diagram-review-filters"
          role="group"
          aria-label={t('canvas.diagram.reviewFilter')}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            event.stopPropagation()
            const next =
              (filters.indexOf(filter) + (event.key === 'ArrowLeft' ? -1 : 1) + filters.length) %
              filters.length
            choose(filters[next]!)
            event.currentTarget.querySelectorAll('button')[next]?.focus()
          }}
        >
          {filters.map((key) => (
            <button
              key={key}
              type="button"
              tabIndex={filter === key ? 0 : -1}
              aria-pressed={filter === key}
              onClick={() => choose(key)}
            >
              {t(`canvas.diagram.${key}`)} <span>{counts[key]}</span>
            </button>
          ))}
        </div>
      )}
      {filters.length === 1 && (
        <strong className="diagram-review-label">
          {t(`canvas.diagram.${filter}`)} {counts[filter]}
        </strong>
      )}
      {relations.length + failed.length > 8 && (
        <input
          type="search"
          className="diagram-review-search"
          aria-label={t('canvas.diagram.searchFiles')}
          placeholder={t('canvas.diagram.searchFiles')}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && search && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.stopPropagation()
              setSearch('')
            }
          }}
        />
      )}
      <div className="diagram-review-list" key={filter + query} data-full={full}>
        {skipped && <p>{t('canvas.diagram.unreadable')}</p>}
        {!groups.size && (
          <p>{t(query ? 'canvas.diagram.noMatches' : 'canvas.diagram.noImports')}</p>
        )}
        {[...groups].map(([from, targets]) =>
          skipped ? (
            <div className="diagram-review-skipped" key={from}>
              {file(from)}
            </div>
          ) : (
            <details key={from} open>
              <summary>
                <WorkbenchIcon role="disclosure" size={12} />
                {file(from)}
                <small>{t('canvas.diagram.importCount', { count: targets.length })}</small>
              </summary>
              <ul>
                {targets.map((to) => (
                  <li key={to}>{file(to)}</li>
                ))}
              </ul>
            </details>
          )
        )}
      </div>
      <div className="diagram-review-footer">
        <span>{t('canvas.diagram.reviewScope')}</span>
        {!!filters.length && (
          <button type="button" aria-pressed={full} onClick={() => setFull(!full)}>
            {t('canvas.diagram.fullPaths')}
          </button>
        )}
      </div>
    </>
  )
})
