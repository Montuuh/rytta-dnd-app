import { useEffect, useRef, useState } from 'react'
import { useIsMutating, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { startingKitStatusQuery } from '@/features/inventory'
import { config } from '@/shared/lib/config'
import { newRequestId } from '@/shared/lib/request-id'
import { startingKitClaimKey, useClaimStartingKit, useStartingKitPreview } from '../../api'
import type { KitLineInput } from '../../domain/kit-line'
import {
  claimChoice,
  defaultSelection,
  isFinalKitError,
  kitErrorReason,
  type KitClaim,
  type KitClaimChoice,
  type KitErrorReason,
} from '../../domain/kit-review'
import type { Build } from '../../domain/sheet'
import { rememberPendingKit, usePendingStartingKit } from '../creation/pending-kit'

/**
 * A claim the reader started on this sheet: from the "Te falta" list (or its claim sheet), or
 * again from the trouble line. Its origin is set when it is sent and never guessed afterwards.
 */
export type SheetClaim =
  | { origin: 'list' | 'retry'; phase: 'inFlight'; failure: KitErrorReason | null; at: number }
  | { origin: 'list' | 'retry'; phase: 'succeeded'; kit: KitClaim; at: number }
  | { origin: 'list' | 'retry'; phase: 'failed'; failure: KitErrorReason; at: number }

/** What the last claim from the sheet did: the kit that arrived (`at`: when it was asked for),
 * or why it did not. */
export type SheetKitOutcome = { kit: KitClaim; at: number } | { error: KitErrorReason }

/**
 * RYT-247: the starting kit as the sheet sees it. The server says whether this account may claim
 * one now (`starting_kit_status`); nothing is guessed from the ledger or the purse. A claim left
 * pending on this device by the creation is asked again with its request id while the server
 * still allows a claim, and forgotten once it says the kit arrived or can no longer come.
 */
export function useSheetKit({
  campaignId,
  characterId,
  build,
  canEdit,
  ownedHere,
}: {
  campaignId: string
  characterId: string
  build: Pick<Build, 'classKey' | 'backgroundKey'>
  canEdit: boolean
  /** The viewer plays this character, or nobody does (a DM's own). */
  ownedHere: boolean
}) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const { pending, forget } = usePendingStartingKit(campaignId, characterId)
  const [run, setRun] = useState<SheetClaim | null>(null)
  const claim = useClaimStartingKit(campaignId)
  const inFlight = useRef(false)
  const live = config.VITE_DATA_MODE === 'supabase' && canEdit
  // The request ids this sheet sent, so its own claims never count as the creation's.
  const ownRequests = useRef(new Set<string>())
  // A claim for this character on its way from the creation that just opened the sheet.
  const creationInFlight =
    useIsMutating({
      mutationKey: startingKitClaimKey(campaignId),
      predicate: (mutation) => {
        const sent = mutation.state.variables as
          { characterId?: string; requestId?: string } | undefined
        return sent?.characterId === characterId && !ownRequests.current.has(sent.requestId ?? '')
      },
    }) > 0
  const status = useQuery({
    ...startingKitStatusQuery(userId, campaignId, characterId),
    enabled: live && !!userId,
  })
  // The server's word settles a claim kept on this device: it arrived, or it can never come.
  const settledOnServer =
    !!status.data &&
    !status.data.can_claim &&
    (status.data.status === 'granted' || status.data.blocked !== 'incomplete')
  useEffect(() => {
    if (pending && settledOnServer && !inFlight.current) forget()
  }, [pending, settledOnServer, forget])
  // A DM may claim for anyone, but a Player's kit is the Player's to take: the DM is offered it
  // only for an unassigned character, or again after undoing one (L6).
  const claimable =
    live &&
    !!status.data?.can_claim &&
    (ownedHere || status.data.status === 'undone') &&
    run?.phase !== 'succeeded'
  const classKey = build.classKey || null
  const backgroundKey = build.backgroundKey || null
  const preview = useStartingKitPreview(
    campaignId,
    claimable ? classKey : null,
    claimable ? backgroundKey : null,
  )

  const send = async (
    origin: 'list' | 'retry',
    choice: KitClaimChoice,
    requestId: string,
    failure: KitErrorReason | null,
  ) => {
    // A ref, so a double tap in one tick sends one claim.
    if (inFlight.current) return
    inFlight.current = true
    ownRequests.current.add(requestId)
    const at = Date.now()
    setRun({ origin, phase: 'inFlight', failure, at })
    try {
      const kit = await claim.mutateAsync({ characterId, choice, requestId })
      // The answer first: forgetting the claim first would drop the busy control for a render.
      setRun({ origin, phase: 'succeeded', kit, at })
      forget()
      return kit
    } catch (error) {
      const reason = kitErrorReason(error instanceof Error ? error.message : '')
      if (isFinalKitError(reason)) forget()
      setRun({ origin, phase: 'failed', failure: reason, at })
    } finally {
      inFlight.current = false
    }
  }
  /** Asks again, from the trouble line, for the kit left pending, with its request id: a claim
   * that did reach the server gets its first answer back instead of a second kit. Without a
   * remembered choice it takes Rytta's defaults from the preview. */
  const retry = async (failure: KitErrorReason) => {
    if (!pending) return
    const choice =
      pending.choice ?? (preview.data ? claimChoice(defaultSelection(preview.data)) : null)
    if (!choice) return
    return send('retry', choice, pending.requestId, failure)
  }
  /** Claims a choice made from the list. It is remembered first, so a lost reply can be retried. */
  const claimNew = async (choice: KitClaimChoice) => {
    const requestId = newRequestId()
    if (userId) rememberPendingKit(userId, campaignId, characterId, { choice, requestId })
    return send('list', choice, requestId, null)
  }
  const outcome: SheetKitOutcome | null =
    run?.phase === 'succeeded'
      ? { kit: run.kit, at: run.at }
      : run?.phase === 'failed'
        ? { error: run.failure }
        : null
  return {
    claimable,
    /** The server's answer, once read: `granted` with its gold for a kit already claimed. */
    status: status.data ?? null,
    /** The server has answered (or was not asked): the sheet can decide what to show. */
    known: !status.isLoading,
    /** The claim the reader started on this sheet, if any. */
    run,
    /** The creation's claim for this character has not answered yet. */
    creationInFlight,
    /** A claim is kept on this device (remembered before it was sent, or after it was lost). */
    kept: !!pending,
    /** Reads the status again (after a kit, when the sheet still holds an older answer). */
    refetch: () => void status.refetch(),
    /** The server is being asked again (after a claim): what the sheet shows may still move. */
    fetching: status.isFetching,
    readAt: status.dataUpdatedAt,
    /** The kept claim, while the server still allows one: what asking again resends. */
    pending: claimable ? pending : null,
    preview,
    outcome,
    busy: run?.phase === 'inFlight',
    retry,
    claimNew,
    /** A failure from the list is forgotten when the reader opens the claim sheet again. */
    clearOutcome: () => setRun((current) => (current?.phase === 'failed' ? null : current)),
  }
}
export type SheetKit = ReturnType<typeof useSheetKit>

export type Created = {
  gold: number | null
  error: KitErrorReason | null
  at: number | null
} | null

/**
 * The input of `kitLineState` for this sheet: the reader's own claim when there is one, else the
 * creation's (on its way, or what it left in the router state), else a failure kept from another
 * visit. `ready` says the reads are newer than the claim.
 */
export function kitLineInput(
  kit: SheetKit,
  created: Created,
  sheet: { missingCount: number; ready: boolean; encumbered: boolean },
): KitLineInput {
  const canRetry = !!kit.pending
  const common = { ...sheet, canRetry }
  const run = kit.run
  if (run)
    return {
      ...common,
      origin: run.origin,
      phase: run.phase,
      failure: run.phase === 'succeeded' ? null : run.failure,
      gold: run.phase === 'succeeded' ? run.kit.gold : null,
    }
  if (kit.creationInFlight)
    return { ...common, origin: 'creation', phase: 'inFlight', failure: null, gold: null }
  if (created) {
    // Kits that could not even be read while creating are asked for from here.
    const failure = created.error ?? (created.gold === null && kit.pending ? 'unavailable' : null)
    return {
      ...common,
      origin: 'creation',
      phase: failure ? 'failed' : 'succeeded',
      failure,
      gold: created.gold,
    }
  }
  return {
    ...common,
    origin: 'none',
    phase: 'idle',
    // A claim kept on this device that the server still expects: said on every visit until it
    // arrives or can no longer come.
    failure: kit.pending ? 'unavailable' : null,
    gold: null,
  }
}
