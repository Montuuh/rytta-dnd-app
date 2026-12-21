import { useRef } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '@/features/auth'
import { useCampaign } from '@/features/campaigns'
import { useClaimStartingKit, useSheetAction } from '../../api'
import {
  isFinalKitError,
  kitErrorReason,
  type KitClaim,
  type KitClaimChoice,
  type KitErrorReason,
} from '../../domain/kit-review'
import type { SheetDraft, SheetRow } from '../../domain/sheet'
import { useSubmitGuard } from '../use-submit-guard'
import { forgetPendingKit, rememberPendingKit } from './pending-kit'

/**
 * Router state of the sheet right after creating (RYT-247): the kit that arrived, or why it did
 * not (`kitError`; a reason other than a final one leaves the choice in `usePendingStartingKit`).
 */
export type CreatedState = {
  created: true
  kit: KitClaim | null
  kitError: KitErrorReason | null
  /** When the kit was asked for: the sheet waits for reads newer than this before it speaks. */
  at?: number
}

/** What creating claims: the choice, or null when the kits could not be read (the sheet asks
 * later with Rytta's defaults). Creating without a request claims nothing (no kit at all). */
export type KitRequest = { choice: KitClaimChoice | null }

/**
 * RYT-247: the starting kit claim that follows a complete save, for quick creation and the full
 * wizard. `remember` keeps the choice and its request id before the save, so a reload in between
 * still finds the kit due on the sheet; `send` claims it and forgets it once it got through or was
 * refused for good. A failure is returned as the sheet's router state, never thrown.
 */
export function useKitClaim(characterId: string) {
  const campaign = useCampaign()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const claim = useClaimStartingKit(campaign.id)
  const remember = (choice: KitClaimChoice | null, requestId: string) => {
    if (userId) rememberPendingKit(userId, campaign.id, characterId, { choice, requestId })
  }
  const send = async (choice: KitClaimChoice, requestId: string): Promise<CreatedState> => {
    const at = Date.now()
    try {
      const granted = await claim.mutateAsync({ characterId, choice, requestId })
      if (userId) forgetPendingKit(userId, campaign.id, characterId)
      return { created: true, kit: granted, kitError: null, at }
    } catch (error) {
      const reason = kitErrorReason(error instanceof Error ? error.message : '')
      if (isFinalKitError(reason) && userId) forgetPendingKit(userId, campaign.id, characterId)
      return { created: true, kit: null, kitError: reason }
    }
  }
  return { claim, remember, send }
}

/**
 * Save the sheet (and the name when it changed) in one go; the server keeps both in order.
 * Then claim the starting kit (RYT-247). A double tap sends one request of each (in-flight
 * guard) and a repeat after a failure reuses the same request ids; once the sheet is saved a
 * retry only claims. The saved sheet is complete, so the creation page leaves for the sheet as
 * soon as it reloads: a claim that fails after the save keeps its choice and request id pending
 * for the sheet to ask again. The sheet replaces the creation URL, so Back never reopens the
 * wizard.
 */
export function useCreateSheet(sheet: SheetRow, currentName: string, sheetPath: string) {
  const campaign = useCampaign()
  const action = useSheetAction(campaign.id)
  const kits = useKitClaim(sheet.character_id)
  const navigate = useNavigate()
  const guard = useSubmitGuard()
  const saved = useRef(false)
  const open = (created: CreatedState) =>
    void navigate(sheetPath, { replace: true, state: created })
  const create = async (draft: SheetDraft, name: string, kit: KitRequest | null = null) => {
    const trimmed = name.trim()
    const saveKey = `save:${sheet.revision}:${JSON.stringify(draft)}`
    const renameKey = `rename:${trimmed}`
    const kitKey = `kit:${JSON.stringify(kit?.choice ?? null)}`
    const finished = await guard.run(async (): Promise<CreatedState> => {
      if (!saved.current) {
        if (trimmed && trimmed !== currentName) {
          await action.mutateAsync({
            kind: 'rename',
            characterId: sheet.character_id,
            name: trimmed,
            requestId: guard.idFor(renameKey),
          })
          guard.done(renameKey)
        }
        // Remembered before the save: a reload in between still finds the kit due on the sheet.
        if (kit) kits.remember(kit.choice, guard.idFor(kitKey))
        await action.mutateAsync({
          kind: 'save',
          characterId: sheet.character_id,
          expectedRevision: sheet.revision,
          draft,
          complete: true,
          requestId: guard.idFor(saveKey),
        })
        guard.done(saveKey)
        saved.current = true
      }
      if (!kit?.choice) return { created: true, kit: null, kitError: null }
      const created = await kits.send(kit.choice, guard.idFor(kitKey))
      if (created.kit) guard.done(kitKey)
      return created
    })
    if (finished) open(finished)
  }
  return { create, action, claim: kits.claim }
}
