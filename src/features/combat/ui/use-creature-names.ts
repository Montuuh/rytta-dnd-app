import { useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { bestiaryLanguage } from '@/features/bestiary'
import { creaturePacksQuery, packIndexQuery, templatesQuery } from '../api'
import { creatureNames, type CreatureName } from '../domain/creature-names'

type Options = {
  enabled: boolean
  staleTime?: number
  retry?: (count: number, error: Error) => boolean
}

/**
 * RYT-257: the names of the campaign's bestiary, for the DM only. `useCreatureCatalog` also loads
 * every stat block and picture list; this reads the packs, their indexes and the campaign's own
 * creatures. Nothing is requested, nor answered from the cache, until `enabled`.
 */
export function useCreatureNames(
  campaignId: string,
  { enabled, staleTime = 30_000, retry = (count) => count < 1 }: Options,
) {
  const { i18n } = useTranslation()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const language = bestiaryLanguage(i18n.resolvedLanguage)
  const on = enabled && userId !== ''
  const reads = { staleTime, retry, enabled: on }
  const packs = useQuery({ ...creaturePacksQuery(userId, campaignId), ...reads })
  const templates = useQuery({ ...templatesQuery(userId, campaignId), ...reads })
  const packList = useMemo(() => (on ? (packs.data ?? []) : []), [on, packs.data])
  const indexes = useQueries({
    queries: packList.map((pack) => ({
      ...packIndexQuery(userId, campaignId, pack),
      retry,
      enabled: on,
    })),
  })
  // useQueries returns new arrays each render: memoize on what they hold.
  const indexKey = indexes.map((query) => query.dataUpdatedAt).join()
  const data = useMemo(
    (): CreatureName[] | undefined =>
      on && (packs.data || templates.data)
        ? creatureNames(
            templates.data ?? [],
            packList.map((pack, at) => ({ pack, rows: indexes[at]?.data?.rows ?? [] })),
            language,
          )
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [on, packs.data, templates.data, packList, indexKey, language],
  )
  const queries = [packs, templates, ...indexes]
  return {
    data,
    error: on ? (queries.find((query) => query.isError)?.error ?? null) : null,
    isPending: on && queries.some((query) => query.isPending),
    isPaused: on && queries.some((query) => query.fetchStatus === 'paused'),
    refetch: () => {
      for (const query of queries) if (query.isError) void query.refetch()
    },
  }
}
