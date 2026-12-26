import type { Acknowledgement } from './snapshot'

/** Bump when a rule, a curve or a heuristic changes: accepted findings then come back. */
export const RULES_VERSION = 1

export type RuleId =
  | 'M1'
  | 'M2'
  | 'M3'
  | 'C1'
  | 'C2'
  | 'C3'
  | 'C4'
  | 'C5'
  | 'C6'
  | 'D1'
  | 'D2'
  | 'D3'
  | 'D4'
  | 'D5'
  | 'D6'
  | 'H1'
  | 'H2'

export type FindingClass = 'money' | 'contradiction' | 'drift' | 'housekeeping'
export type Severity = 'critical' | 'warning' | 'note'
export type Exposure = 'full' | 'low' | 'none'

export const classOf: Record<RuleId, FindingClass> = {
  M1: 'money',
  M2: 'money',
  M3: 'money',
  C1: 'contradiction',
  C2: 'contradiction',
  C3: 'contradiction',
  C4: 'contradiction',
  C5: 'contradiction',
  C6: 'contradiction',
  D1: 'drift',
  D2: 'drift',
  D3: 'drift',
  D4: 'drift',
  D5: 'drift',
  D6: 'drift',
  H1: 'housekeeping',
  H2: 'housekeeping',
}

export const classOrder: FindingClass[] = ['money', 'contradiction', 'drift', 'housekeeping']

/** The wording a finding uses: its rule and, where one rule says two things, which one. */
export type TextId =
  | 'M1'
  | 'M2'
  | 'M3'
  | 'C1'
  | 'C2.low'
  | 'C2.high'
  | 'C3'
  | 'C4.consumable'
  | 'C4.permanent'
  | 'C5'
  | 'C6'
  | 'C6.items'
  | 'D1.above'
  | 'D1.below'
  | 'D2.wealth'
  | 'D2.magic'
  | 'D3.count'
  | 'D3.item'
  | 'D3.stash'
  | 'D4.rich'
  | 'D4.tier'
  | 'D5'
  | 'D6'
  | 'H1'
  | 'H2'

/** A number or a name the sentence names. Keys ending in `Gp` are money, formatted per locale. */
export type Params = Record<string, string | number>

export type Finding = {
  /** `${rule}|${subject}`: stable across runs, the acknowledgement's identity. */
  key: string
  rule: RuleId
  class: FindingClass
  severity: Severity
  exposure: Exposure
  /** What the finding is about (shop, listing, item, character); `[a-z0-9:|-]`. */
  subject: string
  /** The inputs on a log scale: while it holds, an accepted finding stays silent. */
  fingerprint: string
  text: TextId
  params: Params
  /** The main fix has a second way ("other fixes") in the catalogue. */
  alt: boolean
  /** The subject of an item mark on the price ruler: definition id and the price to mark. */
  mark?: { definitionId: string; gp: number; label: string }
  /** Revisions of the shops, listings and items the subject names (`shop:id`), for RYT-209 fixes. */
  revisions: Record<string, number>
  acknowledged: boolean
  /** An accepted finding whose inputs changed (or whose rules changed) since. */
  changed: boolean
  acknowledgementId: string | null
  note: string | null
}

export type RawFinding = Omit<
  Finding,
  'key' | 'class' | 'revisions' | 'acknowledged' | 'changed' | 'acknowledgementId' | 'note'
>

const step = Math.log(1.25)

/** One number on the 1.25x log scale: 100 and 110 share a bucket, 100 and 200 do not. */
export const bucket = (value: number) => (value <= 0 ? 0 : Math.round(Math.log(value) / step))

/** A fingerprint from labelled numbers: `p12|m3`. Lower-case, `[a-z0-9:._|-]`. */
export const fingerprintOf = (parts: Record<string, number | string>) =>
  Object.entries(parts)
    .map(([label, value]) => `${label}${typeof value === 'number' ? bucket(value) : value}`)
    .join('|')

export function severityOf(rule: RuleId, exposure: Exposure, far = false): Severity {
  const kind = classOf[rule]
  if (kind === 'money')
    return exposure === 'full' ? 'critical' : exposure === 'low' ? 'warning' : 'note'
  if (kind === 'contradiction') return 'warning'
  if (kind === 'drift') return far ? 'warning' : 'note'
  return 'note'
}

/** Marks each finding silent, "changed since you accepted it", or untouched by what was accepted. */
export function applyAcknowledgements(
  raw: RawFinding[],
  acknowledgements: Acknowledgement[],
  revisionsOf: (subject: string) => Record<string, number> = () => ({}),
): Finding[] {
  const byKey = new Map(acknowledgements.map((ack) => [`${ack.rule}|${ack.subject}`, ack]))
  return raw.map((finding) => {
    const key = `${finding.rule}|${finding.subject}`
    const ack = byKey.get(key)
    const same =
      !!ack && ack.fingerprint === finding.fingerprint && ack.rules_version === RULES_VERSION
    return {
      ...finding,
      key,
      class: classOf[finding.rule],
      revisions: revisionsOf(finding.subject),
      acknowledged: same,
      changed: !!ack && !same,
      acknowledgementId: ack?.id ?? null,
      note: ack?.note ?? null,
    }
  })
}

const severityRank: Record<Severity, number> = { critical: 0, warning: 1, note: 2 }
export const bySeverity = (a: Finding, b: Finding) =>
  severityRank[a.severity] - severityRank[b.severity] || a.key.localeCompare(b.key)

/** What the command centre home counts: money machines and contradictions that need a look. */
export const countsForHome = (finding: Finding) =>
  !finding.acknowledged &&
  (finding.class === 'money' || finding.class === 'contradiction') &&
  finding.severity !== 'note'
