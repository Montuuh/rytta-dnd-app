import { useEffect, useMemo, useState } from 'react'
import type { SearchDocs } from '../data/types'
import { idleSearch } from '../domain/idle'
import { nextResults, noResults } from './results'
import {
  idleOrder,
  idleScreen,
  idleSections,
  resultsScreen,
  type IdleOrder,
  type SearchScreen,
} from './screen'
import type { ShellState } from './shell'

/** How long the first view waits for the reader's conditions and turn before drawing the rest. */
const patience = 600

/** Whether everything that decides the first view has answered. */
const momentKnown = ({ idle, offline, rulesText }: SearchDocs, conditioned: boolean) => {
  if (offline) return true
  const fights = idle.role === 'dm' || idle.modules.includes('combat')
  return (
    idle.catalog !== null &&
    (idle.role === 'dm' || idle.party !== null) &&
    (!fights || idle.combat !== null) &&
    // The first condition is read where it stands, so its text comes with it.
    (idle.bodiesReady || rulesText.failed || !conditioned)
  )
}

/**
 * What the search draws now. The memory of what is already on screen is part of the state, so
 * `nextResults` and `idleOrder` can keep it in place when something arrives late.
 */
export function useSearchScreen(
  shell: ShellState,
  data: SearchDocs,
  recents: readonly string[],
): SearchScreen & { found: number } {
  const typed = shell.query.trim() !== ''
  const [results, setResults] = useState(noResults)
  const next = typed
    ? nextResults(results, {
        docs: data.docs,
        query: shell.query,
        role: data.role,
        expanded: shell.expanded,
        pending: data.pending,
      })
    : noResults
  if (next !== results) setResults(next)

  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), patience)
    return () => window.clearTimeout(timer)
  }, [])
  const [order, setOrder] = useState<IdleOrder | null>(null)
  const sections = idleSections(order, idleSearch({ ...data.idle, recents }))
  const conditioned = sections.some(({ kind }) => kind === 'affects' || kind === 'acting')
  const nextOrder = typed
    ? null
    : idleOrder(order, sections, waited || momentKnown(data, conditioned))
  if (nextOrder !== order) setOrder(nextOrder)

  const found = useMemo(() => resultsScreen(next), [next])
  if (typed) return { ...found, found: next.found }
  return { ...idleScreen(nextOrder, sections, shell.allActions), found: 0 }
}
