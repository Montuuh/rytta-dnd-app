import type { Context } from '../context'
import { fingerprintOf, severityOf, type RawFinding } from '../findings'

const round2 = (value: number) => Math.round(value * 100) / 100

/**
 * C6 (RYT-211): a quest the DM completed still has a promise nobody paid or voided. One slip for
 * all of them, so a campaign with six forgotten rewards reads as one thing to settle.
 */
export function c6(ctx: Context): RawFinding[] {
  const owed = (ctx.snapshot.promises ?? []).filter(
    (promise) => promise.status === 'open' && promise.quest_status === 'completed',
  )
  if (owed.length === 0) return []
  const totalGp = round2(owed.reduce((sum, promise) => sum + (promise.gold ?? 0), 0))
  return [
    {
      rule: 'C6',
      severity: severityOf('C6', 'none'),
      exposure: 'none',
      subject: 'promises:unpaid',
      fingerprint: fingerprintOf({ n: owed.length, g: totalGp }),
      // Promises of items only have no amount to name.
      text: totalGp > 0 ? 'C6' : 'C6.items',
      alt: false,
      params: { count: owed.length, totalGp },
    },
  ]
}
