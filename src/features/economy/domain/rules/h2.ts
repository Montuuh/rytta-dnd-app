import type { Context } from '../context'
import { wealthBand } from '../curves'
import { fingerprintOf, severityOf, type RawFinding } from '../findings'

/** Fewer adjustments than this are taps on a stepper, not a habit (lead decision, RYT-211). */
const MIN_ADJUSTMENTS = 3
/** A net below this share of the level's wealth target moves too little gold to matter. */
const MIN_NET_SHARE = 0.05

const round2 = (value: number) => Math.round(value * 100) / 100

/**
 * H2 (RYT-211): gold the DM changed by hand since the last level-up with no reason written. One
 * note per character, only for three or more adjustments that add up to 5 % or more of the band
 * target: a few steps of a gold stepper stay silent, and a note is never a warning.
 */
export function h2(ctx: Context): RawFinding[] {
  const manual = ctx.snapshot.journal?.manual
  if (!manual || ctx.level === null) return []
  const target = wealthBand(ctx.level, ctx.charter).target
  const names = new Map(ctx.characters.map((character) => [character.id, character.name]))
  return manual
    .filter(
      (row) =>
        names.has(row.character_id) &&
        row.unreasoned_count >= MIN_ADJUSTMENTS &&
        Math.abs(row.unreasoned_net) >= target * MIN_NET_SHARE,
    )
    .sort((a, b) => names.get(a.character_id)!.localeCompare(names.get(b.character_id)!))
    .map((row) => ({
      rule: 'H2' as const,
      severity: severityOf('H2', 'none'),
      exposure: 'none' as const,
      subject: `character:${row.character_id}`,
      fingerprint: fingerprintOf({ n: row.unreasoned_count, g: Math.abs(row.unreasoned_net) }),
      text: 'H2' as const,
      alt: false,
      params: {
        name: names.get(row.character_id)!,
        count: row.unreasoned_count,
        netGp: round2(row.unreasoned_net),
      },
    }))
}
