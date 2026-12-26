import { useCampaign } from '@/features/campaigns'
import { useAlbum } from '../album-api'
import { useChronicles } from '../api'
import { playerAlbum } from '../domain/album'
import { playerView, type Chronicle } from '../domain/chronicle'
import { shelfState, type Held, type ShelfState } from '../domain/shelf'
import { playerMap } from '../domain/threads'
import { useThreadMap } from '../threads-api'

/**
 * The chronicle and its shelf as the person in front of the screen may see them. The DM previewing
 * as a Player holds the DM's answer, so `playerView` derives both; a campaign still growing needs
 * the album and the map too, to know which of its places only the DM fills.
 */
export function useSeenChronicle(): {
  query: ReturnType<typeof useChronicles>
  chronicle: Chronicle | undefined
  shelf: ShelfState
} {
  const campaign = useCampaign()
  const query = useChronicles()
  const { data } = query
  const previewing = data?.dm === true && campaign.role !== 'dm'
  const growing = previewing && data.shelf && !data.shelf.existing ? data.shelf.places : []
  const album = useAlbum(growing.includes('album'))
  const map = useThreadMap(growing.includes('threads'))
  if (!data || !previewing) return { query, chronicle: data, shelf: shelfState(data) }

  const seen = playerView(data)
  const held: { album?: Held; threads?: Held } = {}
  // What cannot be read stays hidden: a preview never shows more than a Player gets.
  const unknown: Held = { all: 1, seen: 0 }
  let waiting = false
  if (growing.includes('album')) {
    waiting ||= album.isPending
    held.album = album.data
      ? {
          all: album.data.pictures.length,
          seen: playerAlbum(album.data, seen).pictures.length,
        }
      : unknown
  }
  if (growing.includes('threads')) {
    waiting ||= map.isPending
    held.threads = map.data
      ? { all: map.data.threads.length, seen: playerMap(map.data, data).threads.length }
      : unknown
  }
  const chronicle = playerView(data, held)
  return { query, chronicle, shelf: waiting ? 'loading' : shelfState(chronicle) }
}
