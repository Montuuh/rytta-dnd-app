import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { startingKitStatusQuery } from '@/features/inventory'
import { config } from '@/shared/lib/config'
import { newRequestId } from '@/shared/lib/request-id'
import { useClaimStartingKit, useStartingKitPreview } from '../../api'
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

/** What the last claim from the sheet did: the kit that arrived, or why it did not. */
export type SheetKitOutcome = { kit: KitClaim } | { error: KitErrorReason }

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
  const [outcome, setOutcome] = useState<SheetKitOutcome | null>(null)
  const claim = useClaimStartingKit(campaignId)
  const inFlight = useRef(false)
  const live = config.VITE_DATA_MODE === 'supabase' && canEdit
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
    !(outcome && 'kit' in outcome)
  const classKey = build.classKey || null
  const backgroundKey = build.backgroundKey || null
  const preview = useStartingKitPreview(
    campaignId,
    claimable ? classKey : null,
    claimable ? backgroundKey : null,
  )

  const settle = (error: unknown) => {
    const reason = kitErrorReason(error instanceof Error ? error.message : '')
    if (isFinalKitError(reason)) forget()
    setOutcome({ error: reason })
    return reason
  }
  const send = async (choice: KitClaimChoice, requestId: string) => {
    // A ref, so a double tap in one tick sends one claim.
    if (inFlight.current) return
    inFlight.current = true
    setOutcome(null)
    try {
      const kit = await claim.mutateAsync({ characterId, choice, requestId })
      forget()
      setOutcome({ kit })
      return kit
    } catch (error) {
      settle(error)
    } finally {
      inFlight.current = false
    }
  }
  /** Asks again for the kit left pending, with its request id: a claim that did reach the server
   * gets its first answer back instead of a second kit. Without a remembered choice it takes
   * Rytta's defaults from the preview. */
  const retry = async () => {
    if (!pending) return
    const choice =
      pending.choice ?? (preview.data ? claimChoice(defaultSelection(preview.data)) : null)
    if (!choice) return
    return send(choice, pending.requestId)
  }
  /** Claims a choice made on the sheet. It is remembered first, so a lost reply can be retried. */
  const claimNew = async (choice: KitClaimChoice) => {
    const requestId = newRequestId()
    if (userId) rememberPendingKit(userId, campaignId, characterId, { choice, requestId })
    return send(choice, requestId)
  }
  return {
    claimable,
    /** The server's answer, once read: `granted` with its gold for a kit already claimed. */
    status: status.data ?? null,
    /** The server has answered (or was not asked): the sheet can decide what to show. */
    known: !status.isLoading,
    /** The server is being asked again (after a claim): what the sheet shows may still move. */
    fetching: status.isFetching,
    readAt: status.dataUpdatedAt,
    pending: claimable ? pending : null,
    preview,
    outcome,
    busy: claim.isPending,
    retry,
    claimNew,
    clearOutcome: () => setOutcome(null),
  }
}
export type SheetKit = ReturnType<typeof useSheetKit>

export type Created = { gold: number | null; error: KitErrorReason | null } | null

/** Why the kit did not arrive, if the quiet line has to say so: the last claim from the sheet,
 * else what the creation left (a kit that could not even be read counts as not arrived). */
export function kitTrouble(kit: SheetKit, created: Created): KitErrorReason | null {
  const outcome = kit.outcome
  if (outcome) return 'error' in outcome ? outcome.error : null
  // A claim kept on this device that the server still expects is said on every visit until it
  // arrives or can no longer come.
  if (!created) return kit.pending ? 'unavailable' : null
  return created.error ?? (created.gold === null && kit.pending ? 'unavailable' : null)
}
/** The quiet line offers the claim again: the card then leaves its own kit line out. */
export const retryOffered = (kit: SheetKit, created: Created) => {
  const trouble = kitTrouble(kit, created)
  return !!trouble && !isFinalKitError(trouble) && !!kit.pending
}
