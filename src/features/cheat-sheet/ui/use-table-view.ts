import { useCallback, useDeferredValue, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router'
import { combatStateQuery } from '@/features/combat'

/**
 * The fight on screen, if the page is one, and whether it shows the view that a tablet on the table
 * shows too. The address says it but for a fight that began on this screen, which opens at the
 * console and leaves the address as it was: there it is the console once the page has the fight and
 * reads nothing for a table. Until that is known it is the table.
 */
export function useFightOnScreen(userId: string, campaignId: string) {
  const cache = useQueryClient()
  const { pathname, search } = useLocation()
  const fight = /^\/campaign\/[^/]+\/combat\/([^/]+)\/?$/.exec(pathname)?.[1] ?? null
  const view = new URLSearchParams(search).get('view')

  const read = useCallback(
    (asTable: boolean) =>
      cache
        .getQueryCache()
        .find({ queryKey: combatStateQuery(userId, campaignId, fight, asTable).queryKey }),
    [cache, userId, campaignId, fight],
  )
  const subscribe = useCallback(
    (changed: () => void) => cache.getQueryCache().subscribe(changed),
    [cache],
  )
  const forTable = useSyncExternalStore(subscribe, () => read(true)?.isActive() ?? false)
  const here = useSyncExternalStore(subscribe, () => read(false)?.state.data !== undefined)
  // One render later: the page starts to read for the table right after it has the fight.
  const known = useDeferredValue(here ? fight : null, null)

  const console = view === 'console' || (view !== 'table' && known === fight && !forTable)
  return { fight, tableView: fight !== null && !console }
}
