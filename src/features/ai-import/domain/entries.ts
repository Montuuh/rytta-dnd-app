import { z } from 'zod'
import {
  challengeRatings,
  creatureSizes,
  creatureTypes,
  statBlockSchema,
} from '@/features/bestiary'
import {
  backgroundIndexSchema,
  featIndexSchema,
  speciesIndexSchema,
  subclassIndexSchema,
} from '@/features/characters'
import { entryBodySchema, indexRowSchema, srdCategories } from '@/features/glossary'
import { packItemIndexSchema } from '@/features/inventory'

/**
 * RYT-191 (ADR 062): what the importer proposes. The model always writes `rytta-content` entries,
 * `data = { index, en, es }`, in the shapes the app already reads; the same schemas give the model
 * its JSON schema (see ./schema.ts) and check every proposal before it reaches a review card.
 */
export const glossaryImportKinds = srdCategories
export const originImportKinds = ['feat', 'background', 'species', 'subclass'] as const
export const importKinds = [
  'creature',
  'item',
  ...glossaryImportKinds,
  ...originImportKinds,
] as const
export type ImportKind = (typeof importKinds)[number]

/** Kinds a DM keeps in the campaign (P5 A); the rest only go to a Library pack. */
export const campaignKinds = [
  'creature',
  'item',
  'spell',
  'feature',
  'feat',
  'rule',
  'condition',
  'action',
] as const satisfies readonly ImportKind[]
export type CampaignKind = (typeof campaignKinds)[number]
export const isCampaignKind = (kind: string): kind is CampaignKind =>
  (campaignKinds as readonly string[]).includes(kind)

export const importKeyPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const key = z.string().max(80).regex(importKeyPattern)
const names = { name_en: z.string().max(120), name_es: z.string().max(120) }

/** The creature fields the bestiary's pack index needs; the rest is derived from the CR. */
export const creatureIndexSchema = z.object({
  cr: z.enum(challengeRatings as unknown as [string, ...string[]]),
  ac: z.number().int().min(1).max(30),
  hp: z.number().int().min(1),
  init: z.number().int(),
  size: z.array(z.enum(creatureSizes)).min(1),
  type: z.enum(creatureTypes),
})
const itemBodySchema = z.object({ description: z.string().min(1).max(4000) })

const family = <K extends readonly [string, ...string[]], I extends z.ZodType, B extends z.ZodType>(
  kinds: K,
  index: I,
  body: B,
) =>
  z.object({
    kind: z.enum(kinds),
    key,
    ...names,
    data: z.object({ index, en: body.optional(), es: body.optional() }),
  })

export const importEntrySchema = z.union([
  family(['creature'], creatureIndexSchema, statBlockSchema),
  family(['item'], packItemIndexSchema, itemBodySchema),
  family(glossaryImportKinds as unknown as [string, ...string[]], indexRowSchema, entryBodySchema),
  family(['feat'], featIndexSchema, entryBodySchema),
  // RYT-247: starting kits belong to the base pack; an imported background carries none.
  family(['background'], backgroundIndexSchema.omit({ start: true }), entryBodySchema),
  family(['species'], speciesIndexSchema, entryBodySchema),
  family(['subclass'], subclassIndexSchema, entryBodySchema),
])
export type ImportEntry = z.infer<typeof importEntrySchema>

export const importOutputSchema = z.object({ entries: z.array(importEntrySchema) })

export type ImportLanguage = 'es' | 'en'
export type ImportTarget = 'campaign' | 'library'

/** Why a proposal cannot be added: bad shape, missing text, or a kind the target does not keep. */
export type ProposalProblem = 'shape' | 'language' | 'libraryOnly'

export type Proposal =
  | { ok: true; entry: ImportEntry }
  | { ok: false; problem: ProposalProblem; raw: unknown; detail: string }

const issueText = (error: z.ZodError) =>
  error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join('.') || '(entry)'}: ${issue.message}`)
    .join('; ')

/**
 * The model writes null for an optional field it leaves empty (structured outputs need every
 * field present); the app's schemas mean "absent" by a missing key.
 */
export function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, child]) => child !== null)
      .map(([key, child]) => [key, withoutNulls(child)]),
  )
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * What a single-language read leaves for the app to complete: a glossary index names the entry in
 * both languages (the other one is the same name until a translation fills it), and an empty body
 * is no body.
 */
export function normalizeProposal(value: unknown): unknown {
  const raw = withoutNulls(value)
  if (!isObject(raw) || !isObject(raw.data)) return raw
  const data: Record<string, unknown> = { ...raw.data }
  for (const lang of ['en', 'es'] as const)
    if (isObject(data[lang]) && !Object.keys(data[lang]).length) delete data[lang]
  const kind = typeof raw.kind === 'string' ? raw.kind : ''
  if ((glossaryImportKinds as readonly string[]).includes(kind) && isObject(data.index)) {
    const en = typeof raw.name_en === 'string' ? raw.name_en.trim() : ''
    const es = typeof raw.name_es === 'string' ? raw.name_es.trim() : ''
    const index: Record<string, unknown> = { ...data.index }
    if (!index.cat) index.cat = kind
    if (!index.id && typeof raw.key === 'string') index.id = `${kind}.${raw.key}`
    if (!index.en) index.en = en || es
    if (!index.es) index.es = es || en
    data.index = index
  }
  return { ...raw, data }
}

/** Checks one proposal for a target and the language the reader works in. */
export function checkProposal(
  proposal: unknown,
  target: ImportTarget,
  language: ImportLanguage,
): Proposal {
  const raw = normalizeProposal(proposal)
  const parsed = importEntrySchema.safeParse(raw)
  if (!parsed.success) {
    // The family of the proposal's own kind says what is wrong; the union only says "invalid".
    const kind = (raw as { kind?: unknown } | null)?.kind
    const family = importEntrySchema.options.find((option) =>
      option.shape.kind.options.includes(kind as never),
    )
    const error = family?.safeParse(raw).error ?? parsed.error
    return { ok: false, problem: 'shape', raw, detail: issueText(error) }
  }
  const entry = parsed.data
  if (target === 'campaign' && !isCampaignKind(entry.kind))
    return { ok: false, problem: 'libraryOnly', raw, detail: entry.kind }
  const name = language === 'es' ? entry.name_es : entry.name_en
  const body = entry.data[language]
  if (!name.trim() || !body)
    return { ok: false, problem: 'language', raw, detail: `missing ${language} name or text` }
  return { ok: true, entry }
}

/** The proposal's name to show, in the reader's language when it has one. */
export function proposalName(raw: unknown, language: ImportLanguage): string {
  if (!raw || typeof raw !== 'object') return ''
  const item = raw as Record<string, unknown>
  const own = item[language === 'es' ? 'name_es' : 'name_en']
  const other = item[language === 'es' ? 'name_en' : 'name_es']
  return (typeof own === 'string' && own.trim()) || (typeof other === 'string' ? other.trim() : '')
}
