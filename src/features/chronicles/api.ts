import { useEffect, useMemo, useRef } from 'react'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { useCampaign } from '@/features/campaigns'
import { liveChannelUp, livePollInterval } from '@/shared/lib/live-poll'
import {
  archivePerson,
  chroniclesChannelKey,
  deleteEpisode,
  deleteFact,
  deleteMembership,
  getChronicles,
  listPersonHistory,
  redactRevision,
  renameGroup,
  restoreRevision,
  saveEpisode,
  saveFact,
  saveMembership,
  saveNote,
  savePerson,
  subscribeChronicles,
} from './data/repository'
import type {
  Chronicle,
  Episode,
  EpisodeDraft,
  Fact,
  FactDraft,
  GroupField,
  Membership,
  MembershipDraft,
  Person,
  PersonDraft,
} from './domain/chronicle'
import { groupNames, latestEpisode, personDraft } from './domain/chronicle'

/** One write at a time per element: the next reads the revision the previous one left. */
const chains = new Map<string, Promise<unknown>>()
export function serialise<T>(key: string, run: () => Promise<T>): Promise<T> {
  const next = (chains.get(key) ?? Promise.resolve()).catch(() => undefined).then(run)
  chains.set(key, next)
  void next
    .finally(() => {
      if (chains.get(key) === next) chains.delete(key)
    })
    .catch(() => undefined)
  return next
}

/** How often the DM's screens reload: their private changes reach no realtime signal. */
export const dmPollMs = 30_000

export const chroniclesScope = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'chronicles'] as const

const historyScope = (userId: string, campaignId: string, personId: string) =>
  [...chroniclesScope(userId, campaignId), 'history', personId] as const

/** RYT-213: the campaign's cast. Realtime refetches it; polling is the fallback. */
export const chroniclesQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: chroniclesScope(userId, campaignId),
    queryFn: ({ signal }) => getChronicles(campaignId, signal),
    // DM-only changes move no signal, so the DM's other device polls (data audit).
    refetchInterval: (query) =>
      query.state.data?.dm
        ? dmPollMs
        : livePollInterval(liveChannelUp(chroniclesChannelKey(campaignId)), 30_000),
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

/** P1 A: the places or factions in use in the cache, for the card's suggestions (no extra fetch). */
export function useGroupNames(field: GroupField) {
  const { campaign, userId, open } = useChronicleAccess()
  const { data } = useQuery({ ...chroniclesQuery(userId, campaign.id), enabled: open })
  return useMemo(() => groupNames(data?.people ?? [], field), [data, field])
}

/** The cast as the cache holds it, and whether the viewer is its DM (no extra fetch). */
export function useCachedCast() {
  const { campaign, userId, open } = useChronicleAccess()
  const { data } = useQuery({ ...chroniclesQuery(userId, campaign.id), enabled: open })
  // The DM previewing as a Player acts as one.
  return {
    people: data?.people ?? [],
    dm: (data?.dm ?? false) && campaign.role === 'dm',
    memberships: data?.memberships ?? [],
    latest: data ? latestEpisode(data) : 1,
  }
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
  /** A change to some fields of a person, applied to what the cache holds when its turn comes. */
  const patchPerson = (id: string, patch: Partial<PersonDraft>) =>
    serialise(`person:${id}`, () => {
      const current = cache.getQueryData<Chronicle>(scope)?.people.find((p) => p.id === id)
      if (!current) return Promise.reject(new Error('unavailable'))
      return person.mutateAsync({
        id,
        revision: current.revision,
        draft: { ...personDraft(current), ...patch },
      })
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
  // D2 A: the DM erases one change from a person's history.
  const redact = useMutation({
    ...options,
    mutationFn: async (input: { revision: number; personId: string }) => {
      check()
      await redactRevision(campaign.id, input.revision)
      return input.personId
    },
    onSuccess: (personId) => {
      if (same()) settle(personId)
    },
  })
  // E1 A: an episode's title also names its only chapter, so the book reloads with the cast.
  const reload = async () => {
    if (same()) await cache.invalidateQueries({ queryKey: scope })
  }
  const episode = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: EpisodeDraft }) => {
      check()
      return saveEpisode(campaign.id, input.id, input.revision, input.draft)
    },
    onSuccess: async (saved: Episode) => {
      if (!same()) return
      cache.setQueryData<Chronicle>(scope, (list) =>
        list
          ? {
              ...list,
              episodes: [...list.episodes.filter((e) => e.id !== saved.id), saved].sort(
                (a, b) => a.number - b.number,
              ),
            }
          : list,
      )
      await reload()
    },
  })
  const removeEpisode = useMutation({
    ...options,
    mutationFn: async (input: Episode) => {
      check()
      await deleteEpisode(campaign.id, input.id, input.revision)
      return input
    },
    onSuccess: (removed) => {
      if (!same()) return
      cache.setQueryData<Chronicle>(scope, (list) =>
        list ? { ...list, episodes: list.episodes.filter((e) => e.id !== removed.id) } : list,
      )
    },
  })
  // G1 A: one rename for every person of a place or a faction; the answer lists who moved.
  const group = useMutation({
    ...options,
    mutationFn: async (input: {
      field: GroupField
      from: string
      to: string
      only?: string[] | null
    }) => {
      check()
      return renameGroup(campaign.id, input.field, input.from, input.to, input.only ?? null)
    },
    onSuccess: (moved) => {
      if (!same()) return
      cache.setQueryData<Chronicle>(scope, (list) =>
        moved.reduce<Chronicle | undefined>((next, person) => withPerson(next, person), list),
      )
      for (const person of moved) settle(person.id)
    },
  })
  // RYT-240: a membership saved as main changes the person's other ones too: the cast reloads.
  const membership = useMutation({
    ...options,
    mutationFn: async (input: { id: string; revision: number | null; draft: MembershipDraft }) => {
      check()
      return saveMembership(campaign.id, input.id, input.revision, input.draft)
    },
    onSuccess: async (saved) => {
      if (!same()) return
      cache.setQueryData<Chronicle>(scope, (list) =>
        list
          ? { ...list, memberships: [...list.memberships.filter((m) => m.id !== saved.id), saved] }
          : list,
      )
      if (saved.main) await cache.invalidateQueries({ queryKey: scope, exact: true })
    },
  })
  const removeMembership = useMutation({
    ...options,
    mutationFn: async (input: Membership) => {
      check()
      await deleteMembership(campaign.id, input.id, input.revision)
      return input
    },
    onSuccess: (removed) => {
      if (!same()) return
      cache.setQueryData<Chronicle>(scope, (list) =>
        list ? { ...list, memberships: list.memberships.filter((m) => m.id !== removed.id) } : list,
      )
    },
  })
  return {
    membership,
    removeMembership,
    person,
    patchPerson,
    archive,
    note,
    fact,
    removeFact,
    restore,
    redact,
    episode,
    removeEpisode,
    group,
  }
}
