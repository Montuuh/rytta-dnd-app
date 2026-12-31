import { z } from 'zod'
import { ruleCategories, type RulePack } from '../domain/packs'

/** One row of `get_campaign_rule_indexes`; the rest of it is read by `parseRuleIndex`. */
const rowSchema = z.looseObject({
  pack: z.uuid(),
  category: z.enum(ruleCategories),
  version: z.number().int(),
})

type Wanted = Pick<RulePack, 'id' | 'category' | 'version'>
type Waiter = { pack: Wanted; resolve: (index: unknown) => void; reject: (error: unknown) => void }
export type IndexSource = {
  /** Every index of the campaign, in one request; null when they cannot be had like that. */
  all: (campaignId: string) => Promise<unknown>
  /** One of them, at the version asked for. */
  one: (campaignId: string, pack: Wanted) => Promise<unknown>
}

/**
 * RYT-288: opening a campaign asks for the index of each of its packs in the same moment. Two or more
 * are answered by one request. One alone is asked for alone, as when the DM takes a new version of a
 * pack; so is any that the answer lacks or has at another version, and its own request says why.
 */
export function createIndexBatch({ all, one }: IndexSource) {
  const waiting = new Map<string, Waiter[]>()

  const alone = (campaignId: string, { pack, resolve, reject }: Waiter) =>
    void one(campaignId, pack).then(resolve, reject)

  async function flush(campaignId: string) {
    const waiters = waiting.get(campaignId) ?? []
    waiting.delete(campaignId)
    if (waiters.length < 2) return waiters.forEach((waiter) => alone(campaignId, waiter))
    let rows: z.infer<typeof rowSchema>[]
    try {
      rows = z.array(rowSchema).parse((await all(campaignId)) ?? [])
    } catch (error) {
      return waiters.forEach(({ reject }) => reject(error))
    }
    for (const waiter of waiters) {
      const { id, category, version } = waiter.pack
      const row = rows.find((r) => r.pack === id && r.category === category)
      if (row?.version === version) waiter.resolve(row)
      else alone(campaignId, waiter)
    }
  }

  return (campaignId: string, pack: Wanted) =>
    new Promise<unknown>((resolve, reject) => {
      const waiters = waiting.get(campaignId)
      if (waiters) return void waiters.push({ pack, resolve, reject })
      waiting.set(campaignId, [{ pack, resolve, reject }])
      setTimeout(() => void flush(campaignId), 0)
    })
}
