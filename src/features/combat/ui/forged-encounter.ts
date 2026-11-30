import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { xpForCr } from '@/features/bestiary'
import { encountersQuery, useCombatAction } from '../api'
import { npcEntryFor, useCreatureCatalog, useSpellLabel } from './creatures'

/** A creature as the Forge names it: a pack reference, or `template:<id>` for the DM's own. */
export type ForgedCreature = { ref: string; count: number }

/** The bestiary catalog key of a Forge reference. */
export const forgedKey = (ref: string) =>
  ref.startsWith('template:') ? `hb:${ref.slice('template:'.length)}` : `srd:${ref}`

/**
 * RYT-193, RYT-195 (ADR 062): an encounter the Forge proposed, checked against this campaign's
 * catalog (a creature the campaign does not have is never added) and created as a draft fight
 * with the same entries the bestiary adds.
 */
export function useForgedEncounter(campaignId: string) {
  const { state } = useAuth()
  const cache = useQueryClient()
  const catalog = useCreatureCatalog(campaignId)
  const spellLabel = useSpellLabel()
  const action = useCombatAction(campaignId)
  const itemOf = (ref: string) => catalog.items.find((item) => item.key === forgedKey(ref))

  /** The proposal's creatures resolved, with the XP each is worth; null when one is unknown. */
  const resolve = (creatures: readonly ForgedCreature[]) => {
    const resolved = creatures.map((creature) => {
      const item = itemOf(creature.ref)
      if (!item || item.cr === null) return null
      const row = item.source === 'srd' ? catalog.rows.get(item.id) : undefined
      return { item, count: creature.count, xp: row?.xp ?? xpForCr(item.cr) }
    })
    return resolved.every(Boolean) ? (resolved as NonNullable<(typeof resolved)[number]>[]) : null
  }

  const entriesFor = (creatures: readonly ForgedCreature[]) => {
    const resolved = resolve(creatures)
    if (!resolved) return null
    return resolved.map(({ item, count }) =>
      npcEntryFor(
        item,
        catalog.blockFor(item),
        { count, hpMode: 'average', alias: '', hidden: false, share: true, side: 'enemy' },
        spellLabel,
        item.source === 'srd' ? catalog.rows.get(item.id) : undefined,
      ),
    )
  }

  /** Creates a draft encounter named `name` with the creatures; false when it cannot. */
  const create = async (name: string, creatures: readonly ForgedCreature[]) => {
    const userId = state.user?.id
    const entries = entriesFor(creatures)
    if (!userId || !entries?.length) return false
    const query = encountersQuery(userId, campaignId)
    const before = new Set((await cache.fetchQuery({ ...query, staleTime: 0 })).map((e) => e.id))
    await action.mutateAsync({ kind: 'create', name: name.trim().slice(0, 80) || 'Encounter' })
    const after = await cache.fetchQuery({ ...query, staleTime: 0 })
    const id = after.find((encounter) => !before.has(encounter.id))?.id
    if (!id) return false
    await action.mutateAsync({ kind: 'add', encounterId: id, entries })
    return true
  }

  return {
    ready: !catalog.pending && !catalog.bodiesPending,
    resolve,
    entriesFor,
    create,
    nameOf: (ref: string) => itemOf(ref)?.name ?? null,
  }
}
