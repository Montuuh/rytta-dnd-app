import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import { Outlet, useLocation } from 'react-router'
import { config } from '@/shared/lib/config'
import { loadPart } from '@/shared/lib/failed-parts'
import { isTableDisplay } from '@/shared/lib/table-display'
import { SearchSheet, type SearchResultsProps } from './search-sheet'
import { searchStore, useSearchStore } from './search-store'

/**
 * RYT-257: route wrapper inside the glossary layer, so the search reads the campaign's catalog and
 * the Oracle. The frame with the field is here from the start; the results are a part of their own,
 * asked for when a hand reaches the magnifier or at the first opening. When it cannot load the
 * campaign goes on, and the open sheet says so.
 */
export function SearchLayer() {
  const { pathname } = useLocation()
  return (
    <>
      <Outlet />
      {config.VITE_DATA_MODE === 'supabase' && !isTableDisplay(pathname) && <LoadedSearch />}
    </>
  )
}

function LoadedSearch() {
  const { shell, wanted } = useSearchStore()
  const { open } = shell
  const [Results, setResults] = useState<ComponentType<SearchResultsProps> | null>(null)
  const [failures, setFailures] = useState(0)
  const [trying, setTrying] = useState(false)
  const loading = useRef<Promise<void> | null>(null)
  const load = useCallback(() => {
    loading.current ??= loadPart(() => import('./search-results'))
      .then((module) => setResults(() => module.SearchResults))
      .finally(() => {
        loading.current = null
      })
    return loading.current
  }, [])
  /** For a search that is open: how it ends is told in the sheet. */
  const loadInSight = useCallback(
    () =>
      load()
        .catch(() => setFailures((count) => count + 1))
        .finally(() => setTrying(false)),
    [load],
  )

  useEffect(() => () => searchStore.reset(), [])
  useEffect(() => {
    // Asked for as the hand arrives, only to be ready.
    if (wanted) void load().catch(() => undefined)
  }, [wanted, load])
  useEffect(() => {
    if (open && !Results) void loadInSight()
  }, [open, Results, loadInSight])

  return (
    <SearchSheet
      Results={Results}
      failed={failures > 0 && !trying}
      // After an update the old part is gone for good: only the page brings the new one.
      reloads={failures > 1}
      onRetry={() => {
        setTrying(true)
        void loadInSight()
      }}
    />
  )
}
