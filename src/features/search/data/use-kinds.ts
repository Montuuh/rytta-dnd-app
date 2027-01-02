import { useContext, useMemo } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { charactersQuery, partyOverviewQuery } from '@/features/characters'
import { chroniclesQuery } from '@/features/chronicles'
import { combatStateQuery, previewAsPlayer, useCreatureNames } from '@/features/combat'
import { useClassName, useGlossary } from '@/features/glossary'
import { catalogueQuery, inventoryQuery, kept } from '@/features/inventory'
import { playerView, questsQuery } from '@/features/quests'
import { shopAdminQuery, storefrontQuery } from '@/features/shops'
import { PinSlotContext } from '@/shared/ui/pin-slot-context'
import {
  characterDocs,
  creatureDocs,
  itemDocs,
  personDocs,
  questDocs,
  ruleDocs,
  shopAdminDocs,
  storeDocs,
  storefrontDocs,
} from '../domain/documents'
import { goDocs } from '../domain/go'
import type { SearchEntry, SearchEntryOf, SearchKind, SearchRole } from '../domain/types'
import { chain, searchReads, settle, type Read, type SettledRead } from './source'
import type { SearchKindSource } from './types'

/** Who searches, where, and whether the search is open. Every hook below is gated by it. */
export type SearchReader = {
  open: boolean
  offline: boolean
  userId: string
  campaignId: string
  role: SearchRole
  /** Set only for the DM in Player view; `userId` is the previewed Player, null in the generic one. */
  preview: { userId: string | null } | null
  modules: readonly string[]
  language: string
}
/** One hook per kind: null when this reader does not have the kind at all. */
type KindOf<K extends SearchKind> =
  (Omit<SearchKindSource, 'kind' | 'docs'> & { kind: K; docs: readonly SearchEntryOf<K>[] }) | null

const none: readonly never[] = []
const noRetry = () => {}

/** The state of a query, holding what was built from its data. */
const readOf = <T>(query: UseQueryResult<unknown>, data: T | undefined): Read<T> => ({
  data,
  error: query.error ?? (query.isPending || query.isFetching ? query.failureReason : null),
  isPending: query.isPending,
  isPaused: query.fetchStatus === 'paused',
  refetch: query.refetch,
})

function kindOf<K extends SearchKind>(
  kind: K,
  on: boolean,
  { data, status, retry }: SettledRead<readonly SearchEntryOf<K>[]>,
): KindOf<K> {
  return on ? { kind, docs: data ?? none, status, retry } : null
}

/** Players reach a module only while the DM keeps it open; the server does not check them all. */
const reaches = ({ open, role, modules }: SearchReader, module: string) =>
  open && (role === 'dm' || modules.includes(module))

/** Rules and house rules: the catalog the glossary layer already gated for this reader. */
export function useRuleKinds({ open, offline, role, modules }: SearchReader): {
  rule: KindOf<'rule'>
  house: KindOf<'house'>
} {
  const glossary = useGlossary()
  const catalog = open ? (glossary?.catalog ?? null) : null
  const bodies = glossary?.bodies ?? null
  const docs = useMemo(() => {
    const all: SearchEntry[] = catalog ? ruleDocs(catalog, bodies) : []
    return {
      rule: all.filter((doc) => doc.kind === 'rule'),
      house: all.filter((doc) => doc.kind === 'house'),
    }
  }, [catalog, bodies])
  if (!open || !glossary) return { rule: null, house: null }
  const { retry } = glossary
  const failed = !catalog && glossary.indexError
  const status = offline ? 'ready' : failed ? 'error' : catalog ? 'ready' : 'loading'
  const house = settle(
    {
      data: docs.house,
      error: glossary.homebrewError ?? null,
      isPending: !catalog,
      isPaused: false,
      refetch: retry,
    },
    true,
    offline,
  )
  return {
    rule: { kind: 'rule', docs: docs.rule, status, retry },
    house: kindOf('house', role === 'dm' || modules.includes('glossary'), house),
  }
}

/** The character of the Player searching, or of the one the DM previews. */
export function useSearchCharacter(reader: SearchReader): SettledRead<string | null> {
  const { userId, campaignId, preview, role, offline } = reader
  const player = preview ? preview.userId : userId
  const on = reader.open && role === 'player' && player !== null
  const query = useQuery({
    ...charactersQuery(userId, campaignId, player ?? userId),
    ...searchReads,
    enabled: on,
  })
  const first = query.data && (query.data[0]?.id ?? null)
  return settle(readOf(query, first), on, offline)
}

/** Player only: what their character carries. */
export function useItemKind(
  reader: SearchReader,
  character: SettledRead<string | null>,
): KindOf<'item'> {
  const { userId, campaignId, role, preview, offline, language } = reader
  const on = role === 'player' && preview?.userId !== null && reaches(reader, 'inventory')
  const wanted = on && Boolean(character.data)
  const query = useQuery({
    ...inventoryQuery(userId, campaignId, character.data ?? ''),
    ...searchReads,
    enabled: wanted,
  })
  const data = wanted ? query.data : undefined
  const docs = useMemo(() => (data ? itemDocs(data, language) : undefined), [data, language])
  return kindOf('item', on, chain(character, settle(readOf(query, docs), wanted, offline)))
}

/** DM only: the bestiary by name. */
export function useCreatureKind(reader: SearchReader): KindOf<'creature'> {
  const on = reader.open && reader.role === 'dm'
  const names = useCreatureNames(reader.campaignId, {
    enabled: on,
    staleTime: searchReads.staleTime,
    retry: searchReads.retry,
  })
  const { data } = names
  const docs = useMemo(() => data && creatureDocs(data), [data])
  return kindOf('creature', on, settle({ ...names, data: docs }, on, reader.offline))
}

/** DM only: the storeroom. */
export function useStoreKind(reader: SearchReader): KindOf<'store'> {
  const { userId, campaignId, language } = reader
  const on = reader.open && reader.role === 'dm'
  const query = useQuery({ ...catalogueQuery(userId, campaignId), ...searchReads, enabled: on })
  const data = on ? query.data : undefined
  const docs = useMemo(() => data && storeDocs(kept(data), language), [data, language])
  return kindOf('store', on, settle(readOf(query, docs), on, reader.offline))
}

/** The journal. In Player view the cache holds the DM's: it is projected before anything reads it. */
export function useQuestKind(reader: SearchReader): KindOf<'quest'> {
  const { userId, campaignId, role } = reader
  const on = reaches(reader, 'quests')
  const query = useQuery({ ...questsQuery(userId, campaignId), ...searchReads, enabled: on })
  const data = on ? query.data : undefined
  const docs = useMemo(
    () => data && questDocs(role === 'dm' ? data : playerView(data), role),
    [data, role],
  )
  return kindOf('quest', on, settle(readOf(query, docs), on, reader.offline))
}

/** The people of Crónicas; `personDocs` drops the hidden ones for a Player and in Player view. */
export function usePersonKind(reader: SearchReader): KindOf<'person'> {
  const { userId, campaignId, role } = reader
  const on = reaches(reader, 'chronicles')
  const query = useQuery({ ...chroniclesQuery(userId, campaignId), ...searchReads, enabled: on })
  const data = on ? query.data : undefined
  const docs = useMemo(() => data && personDocs(data.people, role), [data, role])
  return kindOf('person', on, settle(readOf(query, docs), on, reader.offline))
}

/** Shops: the DM's own list, or what the character sees, filtered by the server. */
export function useShopKind(
  reader: SearchReader,
  character: SettledRead<string | null>,
): KindOf<'shop'> {
  const { userId, campaignId, role, preview, offline, language } = reader
  const dm = role === 'dm'
  const on = preview?.userId !== null && reaches(reader, 'shops')
  const seen = on && !dm && Boolean(character.data)
  const admin = useQuery({
    ...shopAdminQuery(userId, campaignId),
    ...searchReads,
    enabled: on && dm,
  })
  const front = useQuery({
    ...storefrontQuery(userId, campaignId, character.data ?? ''),
    ...searchReads,
    enabled: seen,
  })
  const all = on && dm ? admin.data : undefined
  const visible = seen ? front.data : undefined
  const docs = useMemo(
    () => (dm ? all && shopAdminDocs(all, language) : visible && storefrontDocs(visible, language)),
    [dm, all, visible, language],
  )
  const read = dm
    ? settle(readOf(admin, docs), on, offline)
    : chain(character, settle(readOf(front, docs), seen, offline))
  return kindOf('shop', on, read)
}

/** The party: names for the results, and the reader's own conditions before typing. */
export function useParty(reader: SearchReader, characterId: string | null) {
  const { open, userId, campaignId, role, preview, offline } = reader
  const className = useClassName()
  const query = useQuery({
    ...partyOverviewQuery(userId, campaignId),
    ...searchReads,
    enabled: open,
  })
  const data = open ? query.data : undefined
  const listed = reaches(reader, 'party')
  const rows = useMemo(
    () =>
      preview
        ? // Read as the DM, no row is their own: the previewed character is.
          data?.map((row) => ({ ...row, is_own: row.id === characterId }))
        : data,
    [data, preview, characterId],
  )
  const docs = useMemo(
    () =>
      rows &&
      listed &&
      characterDocs(rows, role, ({ class_key, class_label }) =>
        class_key ? className('class', class_key) : (class_label ?? ''),
      ),
    [rows, listed, role, className],
  )
  // Teammates' conditions may not be shared, and the DM reads those of whoever is acting.
  const own = useMemo(
    () => (role === 'player' ? rows?.filter((row) => row.is_own) : undefined),
    [rows, role],
  )
  return {
    kind: kindOf('character', listed, settle(readOf(query, docs || none), listed, offline)),
    own: settle(readOf(query, own), open, offline).data ?? null,
  }
}

/** The running fight, for what shows before typing. It is not a kind: a failure says nothing. */
export function useFight(reader: SearchReader, characterId: string | null) {
  const { userId, campaignId, preview } = reader
  const on = reaches(reader, 'combat')
  const query = useQuery({
    ...combatStateQuery(userId, campaignId, null),
    ...searchReads,
    enabled: on,
  })
  const data = on ? query.data : undefined
  const fight = useMemo(
    () =>
      data && preview ? previewAsPlayer(data, new Set(characterId ? [characterId] : [])) : data,
    [data, preview, characterId],
  )
  return settle(readOf(query, fight), on, reader.offline).data ?? null
}

/** "Ir a": nothing to load. */
export function useGoKind({ open, role, campaignId, modules }: SearchReader): KindOf<'go'> {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  // Whoever can pin something has the sheet it is pinned to.
  const cheatSheet = useContext(PinSlotContext) !== null
  const docs = useMemo(
    () =>
      open
        ? goDocs({ role, campaignId, modules, pathname, search, cheatSheet, t: (key) => t(key) })
        : none,
    [open, role, campaignId, modules, pathname, search, cheatSheet, t],
  )
  return open ? { kind: 'go', docs, status: 'ready', retry: noRetry } : null
}
