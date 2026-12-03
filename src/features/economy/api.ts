import { useMemo } from 'react'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import {
  acknowledgeFinding,
  applyEconomyFix,
  getEconomySnapshot,
  mergeLookAlikes,
  revokeAcknowledgement,
  saveEconomyCharter,
  type AcknowledgementInput,
} from './data/repository'
import { analyze } from './domain/engine'
import type { FixAction } from './domain/fixes'
import type { Acknowledgement, Charter, CharterDraft, Snapshot } from './domain/snapshot'

export const economyScope = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'economy'] as const

/** The DM-only snapshot. Not polled: the DM refreshes it, and every write below updates it. */
export const economySnapshotQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: [...economyScope(userId, campaignId), 'snapshot'] as const,
    queryFn: ({ signal }) => getEconomySnapshot(campaignId, signal),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  })

/** The snapshot and the findings the rules draw from it (computed once per snapshot). */
export function useTreasuryAnalysis(campaignId: string, enabled = true) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const query = useQuery({
    ...economySnapshotQuery(userId, campaignId),
    enabled: enabled && userId !== '',
  })
  const analysis = useMemo(() => (query.data ? analyze(query.data) : undefined), [query.data])
  return { query, analysis }
}

/** The command centre home: money machines and contradictions waiting. Hidden on error. */
export function useTreasuryAlerts(campaignId: string, enabled: boolean) {
  const { query, analysis } = useTreasuryAnalysis(campaignId, enabled)
  return { count: analysis?.homeCount ?? 0, ready: query.isSuccess, failed: query.isError }
}

function useGuard() {
  const { state, controller } = useAuth()
  const userId = state.user?.id
  return {
    userId,
    check: () => {
      if (!navigator.onLine || !userId || controller?.getSnapshot().user?.id !== userId)
        throw new Error('unavailable')
    },
    same: () => !!userId && controller?.getSnapshot().user?.id === userId,
  }
}

const snapshotKey = (userId: string, campaignId: string) =>
  [...economyScope(userId, campaignId), 'snapshot'] as const

/** Saves the charter; the answer replaces it in the snapshot, so the findings re-evaluate at once. */
export function useSaveCharter(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { revision: number; draft: CharterDraft; requestId: string }) => {
      check()
      return saveEconomyCharter(campaignId, input.revision, input.draft, input.requestId)
    },
    onSuccess: (charter: Charter) => {
      if (!same()) return
      cache.setQueryData<Snapshot>(snapshotKey(userId!, campaignId), (snapshot) =>
        snapshot ? { ...snapshot, charter } : snapshot,
      )
    },
    onError: async (error) => {
      if (same() && error.message === 'stale')
        await cache.invalidateQueries({ queryKey: snapshotKey(userId!, campaignId) })
    },
  })
}

/** "Es intencionado": accepts a finding at its current fingerprint. */
export function useAcknowledge(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: {
      id: string
      requestId: string
      acknowledgement: AcknowledgementInput
    }) => {
      check()
      const saved = await acknowledgeFinding(
        campaignId,
        input.id,
        input.acknowledgement,
        input.requestId,
      )
      return (
        saved ??
        ({
          id: input.id,
          ...input.acknowledgement,
          created_at: new Date().toISOString(),
        } satisfies Acknowledgement)
      )
    },
    onSuccess: (saved: Acknowledgement) => {
      if (!same()) return
      cache.setQueryData<Snapshot>(snapshotKey(userId!, campaignId), (snapshot) =>
        snapshot
          ? {
              ...snapshot,
              acknowledgements: [
                ...snapshot.acknowledgements.filter(
                  (ack) =>
                    ack.id !== saved.id &&
                    !(ack.rule === saved.rule && ack.subject === saved.subject),
                ),
                saved,
              ],
            }
          : snapshot,
      )
    },
  })
}

export function useRevoke(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { id: string; requestId: string }) => {
      check()
      await revokeAcknowledgement(campaignId, input.id, input.requestId)
      return input.id
    },
    onSuccess: (id) => {
      if (!same()) return
      cache.setQueryData<Snapshot>(snapshotKey(userId!, campaignId), (snapshot) =>
        snapshot
          ? { ...snapshot, acknowledgements: snapshot.acknowledgements.filter((a) => a.id !== id) }
          : snapshot,
      )
    },
  })
}

/**
 * RYT-209: applies a batch of fixes (or Undo: the inverse the server returned) with one request id.
 * The whole campaign scope refreshes afterwards because prices, resale and rarity show in the
 * shops, the storeroom and the Treasury at once. A stale screen refetches and says so.
 */
export function useFixMutation(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: { actions: FixAction[]; requestId: string }) => {
      check()
      return applyEconomyFix(campaignId, input.actions, input.requestId)
    },
    onSettled: async (_data, error) => {
      if (!same()) return
      // A refusal other than a stale screen changed nothing: no refetch needed.
      if (!error || error.message === 'stale')
        await cache.invalidateQueries({ queryKey: ['private', userId!, 'campaign', campaignId] })
    },
  })
}

/** RYT-209: merging look-alike items. It cannot be undone; the sheet says so first. */
export function useMergeMutation(campaignId: string) {
  const { userId, check, same } = useGuard()
  const cache = useQueryClient()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (input: {
      source: { id: string; revision: number }
      target: { id: string; revision: number }
      requestId: string
    }) => {
      check()
      return mergeLookAlikes(campaignId, input.source, input.target, input.requestId)
    },
    onSettled: async (_data, error) => {
      if (!same()) return
      if (!error || error.message === 'stale')
        await cache.invalidateQueries({ queryKey: ['private', userId!, 'campaign', campaignId] })
    },
  })
}
