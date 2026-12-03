import type { Context } from '../context'
import { fingerprintOf, severityOf, type RawFinding } from '../findings'

/** H1: items held or listed that no price, value or reference can appraise. One slip for all. */
export function h1(ctx: Context): RawFinding[] {
  const inPlay = new Set<string>()
  for (const holding of ctx.snapshot.holdings) inPlay.add(holding.definition_id)
  for (const listing of ctx.snapshot.listings) inPlay.add(listing.definition_id)
  const unappraised = ctx.snapshot.definitions
    .filter(
      (definition) =>
        inPlay.has(definition.id) &&
        !definition.archived &&
        definition.category !== 'quest' &&
        !(definition.value_gp && definition.value_gp > 0) &&
        ctx.references.get(definition.id)?.gp == null &&
        ctx.references.get(definition.id)?.source !== 'priceless',
    )
    .sort((a, b) => a.name.localeCompare(b.name))
  if (unappraised.length === 0) return []
  return [
    {
      rule: 'H1',
      severity: severityOf('H1', 'none'),
      exposure: 'none',
      subject: 'items:unappraised',
      fingerprint: fingerprintOf({ n: unappraised.length }),
      text: 'H1',
      alt: false,
      params: {
        count: unappraised.length,
        names: unappraised
          .slice(0, 3)
          .map((definition) => definition.name)
          .join(', '),
        more: Math.max(0, unappraised.length - 3),
      },
    },
  ]
}
