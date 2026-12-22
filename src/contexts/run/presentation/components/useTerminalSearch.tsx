import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type RefObject
} from 'react'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import type {
  TerminalSearchResults,
  TerminalSurface
} from '../terminal-surface/terminalSurfaceRegistry'

export function useTerminalSearch(
  surfaceRef: RefObject<TerminalSurface | null>,
  identityKey: string | null
) {
  const { t } = useI18n()
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<TerminalSearchResults>({
    resultCount: 0,
    resultIndex: 0
  })
  const openSearch = useCallback(() => {
    setIsSearchOpen(true)
    searchInputRef.current?.focus()
    searchInputRef.current?.select()
  }, [])
  const [scope, setScope] = useState(identityKey)
  if (scope !== identityKey) {
    setScope(identityKey)
    setIsSearchOpen(false)
    setSearchQuery('')
    setSearchResults({ resultCount: 0, resultIndex: 0 })
  }
  const closeSearch = useCallback(() => {
    surfaceRef.current?.clearSearch()
    setIsSearchOpen(false)
    surfaceRef.current?.focus()
  }, [surfaceRef])

  useEffect(() => {
    if (!isSearchOpen) return
    const query = searchInputRef.current?.value
    if (query) surfaceRef.current?.find(query, 'incremental')
    searchInputRef.current?.focus()
    searchInputRef.current?.select()
  }, [isSearchOpen, surfaceRef])

  const changeSearchQuery = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const query = event.target.value
      setSearchQuery(query)
      surfaceRef.current?.find(query, 'incremental')
    },
    [surfaceRef]
  )

  const handleSearchKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closeSearch()
        return
      }
      if (event.key !== 'Enter') return
      event.preventDefault()
      surfaceRef.current?.find(searchQuery, event.shiftKey ? 'previous' : 'next')
    },
    [closeSearch, searchQuery, surfaceRef]
  )

  const search = isSearchOpen ? (
    <div
      className="terminal-search nodrag nopan nowheel"
      onKeyDown={(event) => event.stopPropagation()}
      role="group"
      aria-label={t('terminal.search.controls')}
      onPointerDownCapture={(event) => event.stopPropagation()}
    >
      <input
        ref={searchInputRef}
        type="search"
        value={searchQuery}
        aria-label={t('terminal.search.input')}
        placeholder={t('terminal.search.placeholder')}
        onChange={changeSearchQuery}
        onKeyDown={handleSearchKeyDown}
      />
      <span className="terminal-search__results" aria-live="polite">
        {searchResults.resultCount > 0 ? searchResults.resultIndex + 1 : 0} /{' '}
        {searchResults.resultCount}
      </span>
      <button
        type="button"
        aria-label={t('terminal.search.previous')}
        onClick={() => surfaceRef.current?.find(searchQuery, 'previous')}
      >
        ↑
      </button>
      <button
        type="button"
        aria-label={t('terminal.search.next')}
        onClick={() => surfaceRef.current?.find(searchQuery, 'next')}
      >
        ↓
      </button>
      <button type="button" aria-label={t('terminal.search.close')} onClick={closeSearch}>
        ×
      </button>
    </div>
  ) : null
  return { search, openSearch, setSearchResults }
}
