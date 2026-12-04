import { useEffect, useRef } from 'react'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { useCampaign } from '@/features/campaigns'
import { liveChannelUp, livePollInterval } from '@/shared/lib/live-poll'
import {
  archivePerson,
  chroniclesChannelKey,
  deleteFact,
  getChronicles,
  listPersonHistory,
  restoreRevision,
  saveFact,
  saveNote,
  savePerson,
  subscribeChronicles,
} from './data/repository'
import type { Chronicle, Fact, FactDraft, Person, PersonDraft } from './domain/chronicle'

export const chroniclesScope = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'chronicles'] as const

const historyScope = (userId: string, campaignId: string, personId: string) =>
  [...chroniclesScope(userId, campaignId), 'history', personId] as const

/** RYT-213: the campaign's cast. Realtime refetches it; polling is the fallback. */
export const chroniclesQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: chroniclesScope(userId, campaignId),
    queryFn: ({ signal }) => getChronicles(campaignId, signal),
    refetchInterval: () =>
      livePollInterval(liveChannelUp(chroniclesChannelKey(campaignId)), 30_000),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  })

/** Whether the signed-in account may open Crónicas in the current campaign (presentation only). */
export function useChronicleAccess() {
  const campaign = useCampaign()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  // The DM previewing as a Player sees the module only if Players would.
  const open = campaign.role === 'dm' || (campaign.player_modules ?? []).includes('chronicles')
  return { campaign, userId, open: open && userId !== '' }
}

/** The cast, refreshed live while the module is open. */
export function useChronicles() {
  const { campaign, userId, open } = useChronicleAccess()
  const cache = useQueryClient()
  const query = useQuery({ ...chroniclesQuery(userId, campaign.id), enabled: open })
  const lastRevision = useRef<number | null>(null)
  useEffect(() => {
    if (!open) return
    lastRevision.current = null
    return subscribeChronicles(campaign.id, (signal) => {
      const scope = chroniclesScope(userId, campaign.id)
      // A book save (RYT-216) moves only the book's half of the signal: reload the book alone.
      if (signal && signal.revision === lastRevision.current) {
        void cache.invalidateQueries({ queryKey: [...scope, 'book'] })
        return
      }
      lastRevision.current = signal?.revision ?? null
      void cache.invalidateQueries({ queryKey: scope })
    })
  }, [cache, campaign.id, open, userId])
  return query
}

export function usePersonHistory(personId: string | null) {
  const { campaign, userId, open } = useChronicleAccess()
  return useQuery({
    queryKey: historyScope(userId, campaign.id, personId ?? ''),
    queryFn: ({ signal }) => listPersonHistory(campaign.id, personId!, signal),
    enabled: open && personId !== null,
    retry: 1,
  })
}

const withPerson = (list: Chronicle | undefined, person: Person) =>
  list ? { ...list, people: [...list.people.filter((p) => p.id !== person.id), person] } : list

const withFacts = (
  list: Chronicle | undefined,
  personId: string,
  edit: (facts: Fact[]) => Fact[],
) =>
  list
    ? {
        ...list,
        people: list.people.map((p) => (p.id === personId ? { ...p, facts: edit(p.facts) } : p)),
      }
    : list

/** Every write of the cast. Each answer replaces its element; a refused write reloads the cast. */
export function useChronicleWrites() {
  const { campaign, userId } = useChronicleAccess()
  const { controller } = useAuth()
  const cache = useQueryClient()
  const scope = chroniclesScope(userId, campaign.id)
  const same = () => !!userId && controller?.getSnapshot().user?.id === userId
  const check = () => {
    if (!navigator.onLine || !same()) throw new Error('unavailable')
  }
  const settle = (personId: string) => {
    void cache.invalidateQueries({ queryKey: historyScope(userId, campaign.id, personId) })
  }
  const recover = async (error: Error) => {
    if (same() && error.message !== 'invalid') await cache.invalidateQueries({ queryKey: scope })
  }
  const put = (person: Person) => {
    if (!same()) return
    cache.setQueryData<Chronicle>(scope, (list) => withPerson(list, person))
    settle(person.id)
  }
  const options = { retry: false, networkMode: 'always', onError: recover } as const

  const person = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: PersonDraft }) => {
      check()
      return savePerson(campaign.id, input.id, input.revision, input.draft)
    },
    onSuccess: put,
  })
  const archive = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number; archived: boolean }) => {
      check()
      return archivePerson(campaign.id, input.id, input.revision, input.archived)
    },
    onSuccess: put,
  })
  const note = useMutation({
    ...options,
    mutationFn: async (input: { id: string; body: string }) => {
      check()
      return saveNote(campaign.id, input.id, input.body)
    },
    onSuccess: put,
  })
  const fact = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: FactDraft }) => {
      check()
      return saveFact(campaign.id, input.id, input.revision, input.draft)
    },
    onSuccess: (saved) => {
      if (!same()) return
      cache.setQueryData<Chronicle>(scope, (list) =>
        withFacts(list, saved.person_id, (facts) => [
          ...facts.filter((f) => f.id !== saved.id),
          saved,
        ]),
      )
      settle(saved.person_id)
    },
  })
  const removeFact = useMutation({
    ...options,
    mutationFn: async (input: Fact) => {
      check()
      await deleteFact(campaign.id, input.id, input.revision)
      return input
    },
    onSuccess: (removed) => {
      if (!same()) return
      cache.setQueryData<Chronicle>(scope, (list) =>
        withFacts(list, removed.person_id, (facts) => facts.filter((f) => f.id !== removed.id)),
      )
      settle(removed.person_id)
    },
  })
  const restore = useMutation({
    ...options,
    mutationFn: async (input: { revision: number; personId: string }) => {
      check()
      await restoreRevision(campaign.id, input.revision)
      return input.personId
    },
    onSuccess: async (personId) => {
      if (!same()) return
      settle(personId)
      await cache.invalidateQueries({ queryKey: scope, exact: true })
    },
  })
  return { person, archive, note, fact, removeFact, restore }
}
