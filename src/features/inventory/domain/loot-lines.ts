import { z } from 'zod'
import { newRequestId } from '@/shared/lib/request-id'

/** What a delivery and a saved batch say of each thing: how much, and for whom or for the stash. */
const units = { definition_id: z.uuid(), quantity: z.number().int().min(1).max(1000) }
export const lootAllocationSchema = z.union([
  z.object({ character_id: z.uuid(), ...units }),
  // RYT-265 (G7): what goes to the group's stash.
  z.object({ stash: z.literal(true), ...units }),
])
export type LootAllocation = z.infer<typeof lootAllocationSchema>

export const mostUnits = 1000
export const mostAllocations = 100

/**
 * Who a line is for. Nobody in particular is the stash, so no line is ever without a destination.
 * `null` is a line laid down before the group was read: it takes the usual destination then.
 */
export type Recipients = string[] | null
export type LootLine = { key: string; itemId: string; quantity: number; recipients: Recipients }

export const newLine = (
  itemId: string,
  quantity: number,
  recipients: Recipients = null,
): LootLine => ({ key: newRequestId(), itemId, quantity, recipients })

export type LootPerson = {
  id: string
  name: string
  classKey: string | null
  portraitPath: string | null
  /** Did not come today; what they are given waits in their satchel. */
  away: boolean
}
type PersonRow = Omit<LootPerson, 'away'> & {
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
    .map(({ id, name, classKey, portraitPath, absent }) => ({
      id,
      name,
      classKey,
      portraitPath,
      away: absent,
    }))
}

/** Where a new line goes: the stash, or the only character when there is no group. */
export const usualRecipients = (people: readonly { id: string }[]) =>
  people.length === 1 ? [people[0]!.id] : []

export const settled = <T extends { recipients: Recipients }>(line: T, usual: string[]): T =>
  line.recipients === null ? { ...line, recipients: usual } : line

export const toggled = (recipients: readonly string[], id: string) =>
  recipients.includes(id) ? recipients.filter((other) => other !== id) : [...recipients, id]

/** The lines a saved batch was made of; each keeps its destinations. */
export function fromBatch(allocations: readonly LootAllocation[]) {
  const lines: LootLine[] = []
  for (const allocation of allocations) {
    const { definition_id, quantity } = allocation
    if ('stash' in allocation) {
      lines.push(newLine(definition_id, quantity, []))
      continue
    }
    const line = lines.find(
      (entry) =>
        entry.itemId === definition_id && entry.quantity === quantity && entry.recipients?.length,
    )
    if (line) line.recipients!.push(allocation.character_id)
    else lines.push(newLine(definition_id, quantity, [allocation.character_id]))
  }
  return lines
}

/** What is sent. Two lines of one thing for the same destination are one allocation. */
export function allocationsOf(lines: readonly LootLine[], revisionOf: (itemId: string) => number) {
  const joined = new Map<string, LootAllocation & { revision: number }>()
  for (const { itemId, quantity, recipients } of lines)
    for (const id of recipients?.length ? recipients : [null]) {
      const key = `${id}:${itemId}`
      const prior = joined.get(key)
      if (prior) prior.quantity += quantity
      else {
        const thing = { definition_id: itemId, quantity, revision: revisionOf(itemId) }
        joined.set(key, id === null ? { stash: true, ...thing } : { character_id: id, ...thing })
      }
    }
  return [...joined.values()]
}

export type LootThing = { itemId: string; quantity: number } | { gold: number }
export type LootWhere = {
  /** People who receive exactly the same, together. */
  people: { names: string[]; things: LootThing[] }[]
  stash: LootThing[]
}
/** Where everything goes, to say it in one line. */
export function whereTo(
  allocations: readonly LootAllocation[],
  gold: { amount: number; recipients: readonly string[] } | null,
  people: readonly { id: string; name: string }[],
): LootWhere {
  const things = (id: string | null): LootThing[] => [
    ...allocations
      .filter((entry) => ('stash' in entry ? null : entry.character_id) === id)
      .map(({ definition_id, quantity }) => ({ itemId: definition_id, quantity })),
    ...(gold && (id === null ? gold.recipients.length === 0 : gold.recipients.includes(id))
      ? [{ gold: gold.amount }]
      : []),
  ]
  const groups = new Map<string, LootWhere['people'][number]>()
  for (const person of people) {
    const own = things(person.id)
    if (own.length === 0) continue
    const key = JSON.stringify(own)
    const group = groups.get(key)
    if (group) group.names.push(person.name)
    else groups.set(key, { names: [person.name], things: own })
  }
  return { people: [...groups.values()], stash: things(null) }
}

/** Why a delivery failed. `blocks`: the same delivery would be refused again. */
export const lootFailures = {
  batchLimit: { text: 'loot.full', blocks: true },
  batchName: { text: 'loot.nameConflict', blocks: true },
  stale: { text: 'loot.changed', blocks: true },
  gone: { text: 'loot.changed', blocks: true },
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
