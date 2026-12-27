import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass'
import { XCircleIcon } from '@phosphor-icons/react/dist/csr/XCircle'
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../../../i18n/useI18n'
import {
  prepareSettingsSearch,
  searchSettings,
  type SearchDestination
} from './settingsSearchIndex'
import './settings-search.css'

export function SettingsSearch({
  compact,
  backButton,
  children,
  onChoose,
  onSearch
}: {
  compact: boolean
  backButton: ReactNode
  children: ReactNode
  onChoose: (result: SearchDestination) => void
  onSearch: () => void
}) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const id = useId()
  const searching = !!query.trim()
  const results = useMemo(() => (searching ? searchSettings(query, t) : []), [query, searching, t])
  const activeIndex = index < results.length ? index : 0
  const current = results[activeIndex]
  const optionId = (i: number) => id + '-' + i
  const showInput = !compact || expanded
  useLayoutEffect(() => {
    if (expanded) input.current?.focus()
  }, [expanded])
  useLayoutEffect(() => {
    if (searching)
      document.getElementById(id + '-' + activeIndex)?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, results, searching, id])

  function change(value: string) {
    setQuery(value)
    setIndex(0)
  }
  function close() {
    change('')
    setExpanded(false)
  }
  function choose(result: SearchDestination) {
    close()
    onChoose(result)
  }

  return (
    <>
      <header className="application-settings-header">
        {backButton}
        {compact && (
          <button
            type="button"
            ref={toggle}
            className="settings-search-toggle"
            aria-label={t('settings.search')}
            tabIndex={expanded ? -1 : 0}
            aria-expanded={expanded}
            onClick={() => setExpanded(true)}
          >
            <MagnifyingGlassIcon size={16} aria-hidden="true" />
          </button>
        )}
        {showInput && (
          <div
            className="settings-search-field settings-search-global"
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || (!query && !compact)) return
              event.stopPropagation()
              event.preventDefault()
              close()
              if (compact) toggle.current?.focus()
              else input.current?.focus()
            }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) close()
            }}
          >
            <MagnifyingGlassIcon size={15} aria-hidden="true" />
            <input
              role="combobox"
              ref={input}
              type="text"
              autoComplete="off"
              aria-autocomplete="list"
              aria-label={t('settings.search')}
              placeholder={t('settings.search')}
              value={query}
              aria-expanded={searching}
              aria-controls={searching ? id : undefined}
              aria-activedescendant={current ? optionId(activeIndex) : undefined}
              onFocus={() => {
                prepareSettingsSearch(t)
                setExpanded(true)
                onSearch()
              }}
              onChange={(event) => {
                onSearch()
                change(event.target.value)
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) {
                  event.stopPropagation()
                  return
                }
                const key = event.key
                if (key === 'Enter' && current) {
                  event.preventDefault()
                  event.stopPropagation()
                  choose(current)
                } else if (results.length && (key === 'ArrowDown' || key === 'ArrowUp')) {
                  event.preventDefault()
                  setIndex(
                    (activeIndex + (key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
                  )
                }
              }}
            />
            {!!query && (
              <button
                type="button"
                aria-label={t('settings.clearFind')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  change('')
                  input.current?.focus()
                }}
              >
                <XCircleIcon weight="fill" size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </header>
      {searching ? (
        <div
          className="settings-search-results"
          id={id}
          role="listbox"
          aria-label={t('settings.search')}
          onMouseDown={(event) => event.preventDefault()}
        >
          {!results.length && <div role="status">{t('settings.search.empty')}</div>}
          {results.map((result, i) => (
            <div
              key={result.item ?? result.pane}
              role="option"
              id={optionId(i)}
              aria-selected={activeIndex === i}
              aria-label={result.label}
              aria-description={result.category}
              onClick={() => choose(result)}
            >
              <span>{result.label}</span>
              {result.category && <small>{result.category}</small>}
            </div>
          ))}
        </div>
      ) : (
        children
      )}
    </>
  )
}
