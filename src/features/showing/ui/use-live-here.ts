import type { ShowSource } from '@/shared/ui/show-context'
import { useDmShows } from '../api'
import { stripView } from '../domain/words'
import { useShownAs } from './notice-store'

/** The picture on this screen, while it is being shown; null when it is not, or for whoever is no DM. */
export function useLiveHere(campaignId: string | null, source: ShowSource) {
  const showId = useShownAs(source)
  const { data } = useDmShows(showId === null ? null : campaignId)
  if (!data || showId === null || campaignId === null) return null
  const view = stripView(data)
  const items = view.kind === 'one' ? [view.item] : view.kind === 'several' ? view.items : []
  return items.find(({ show }) => show.id === showId) ?? null
}
