import { z } from 'zod'

/** What a delivery and a saved batch say of each thing: how much, and for whom or for the stash. */
const units = { definition_id: z.uuid(), quantity: z.number().int().min(1).max(1000) }
export const lootAllocationSchema = z.union([
  z.object({ character_id: z.uuid(), ...units }),
  // RYT-265 (G7): what goes to the group's stash.
  z.object({ stash: z.literal(true), ...units }),
])
export type LootAllocation = z.infer<typeof lootAllocationSchema>

export const mostUnits = 1000

export type LootPerson = {
  id: string
  name: string
  classKey: string | null
  portraitPath: string | null
  /** Did not come today; what they are given waits in their satchel. */
  away: boolean
  /** The DM's own, without a Player. */
  spare: boolean
  gold: number
}
type PersonRow = Omit<LootPerson, 'away' | 'spare'> & {
  user_id: string | null
  is_active: boolean
  absent: boolean
  archived_at: string | null
}
/** Who can be given things: who came, then who did not, then the DM's own characters. */
export const lootPeople = (rows: readonly PersonRow[]): LootPerson[] => {
  const place = (row: PersonRow) => (row.user_id === null ? 2 : row.absent ? 1 : 0)
  return rows
    .filter((row) => !row.archived_at && (row.is_active || row.absent))
    .sort((a, b) => place(a) - place(b))
    .map(({ id, name, classKey, portraitPath, absent, user_id, gold }) => ({
      id,
      name,
      classKey,
      portraitPath,
      away: absent,
      spare: user_id === null,
      gold,
    }))
}

export const toggled = (recipients: readonly string[], id: string) =>
  recipients.includes(id) ? recipients.filter((other) => other !== id) : [...recipients, id]

/** Why a delivery failed. `blocks`: the same delivery would be refused again. */
export const lootFailures = {
  batchLimit: { text: 'loot.full', blocks: true },
  batchName: { text: 'loot.nameConflict', blocks: true },
  stale: { text: 'loot.changed', blocks: true },
  gone: { text: 'loot.changed', blocks: true },
  // RYT-273: the stash has less than what was asked of it.
  insufficient: { text: 'loot.less', blocks: true },
  forbidden: { text: 'inventory.error.forbidden', blocks: true },
  stashFull: { text: 'loot.stashFull', blocks: true },
  refused: { text: 'loot.refused', blocks: false },
  // The server stopped before looking at it.
  interrupted: { text: 'loot.refused', blocks: false },
  offline: { text: 'loot.offline', blocks: false },
  // No answer: it may be done. Only the same request can be sent, which is delivered once.
  lost: { text: 'loot.retry', blocks: false },
} as const
export type LootFailure = keyof typeof lootFailures
export const lootFailure = (message: string): LootFailure =>
  Object.hasOwn(lootFailures, message) ? (message as LootFailure) : 'lost'
/**
 * What is known after sending again a delivery that had no answer. Only the server's own word on it
 * says it was not done; without connection, or stopped on the way, it is as unknown as before.
 */
export const knownAfter = (unanswered: boolean, failure: LootFailure): LootFailure =>
  unanswered && ['offline', 'interrupted', 'forbidden'].includes(failure) ? 'lost' : failure
