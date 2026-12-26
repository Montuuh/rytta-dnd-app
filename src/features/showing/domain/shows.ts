import { z } from 'zod'

/** RYT-266: what the DM shows, as the database answers it. */

const instant = z.iso.datetime({ offset: true })
const text = z.string().default('')

/** Characters of each text; the database counts the same. */
export const contentLimits = {
  picture: { title: 280, alt: 500 },
  letter: { greeting: 120, body: 4000, signature: 60 },
  note: { body: 1200 },
  poster: { title: 40, who: 60, body: 600, reward: 40, reward_for: 80, signature: 60 },
  card: { title: 80, body: 4000 },
} as const
export const labelMax = 120

const contentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('picture'), title: text, alt: text }),
  z.object({ kind: z.literal('letter'), greeting: text, body: text, signature: text }),
  z.object({ kind: z.literal('note'), body: text }),
  z.object({
    kind: z.literal('poster'),
    title: text,
    who: text,
    body: text,
    reward: text,
    reward_for: text,
    signature: text,
  }),
  z.object({ kind: z.literal('card'), title: text, body: text }),
])
export type ShowContent = z.infer<typeof contentSchema>
export type ShowKind = ShowContent['kind']
export type PaperKind = 'letter' | 'note' | 'poster'

const pictureSchema = z.object({
  full_path: z.string().min(1),
  thumb_path: z.string().nullable(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
})
export type ShownPicture = z.infer<typeof pictureSchema>

const base = z.object({
  id: z.uuid(),
  kind: z.string(),
  content: z.record(z.string(), z.unknown()),
  picture: pictureSchema.nullable(),
  shown_at: instant,
})
/** The kind joins its words, so one value says what to draw. */
function withContent<Row extends z.infer<typeof base>>(row: Row, ctx: z.RefinementCtx) {
  const { kind, content, ...rest } = row
  const read = contentSchema.safeParse({ ...content, kind })
  if (!read.success || (kind === 'picture' && !row.picture)) {
    ctx.addIssue({ code: 'custom', message: 'content' })
    return z.NEVER
  }
  return { ...rest, content: read.data }
}

/** A row that does not read is left out alone: the others still open. */
const rowsOf = <Row>(schema: z.ZodType<Row>) =>
  z.array(z.unknown()).transform((rows) =>
    rows.flatMap((row) => {
      const read = schema.safeParse(row)
      return read.success ? [read.data] : []
    }),
  )

const forWhom = {
  by: z.string().nullable(),
  for_all: z.boolean(),
  others: z.array(z.string()).default([]),
  more: z.number().int().nonnegative().default(0),
}

const myShowSchema = base
  .extend({
    ...forWhom,
    campaign_id: z.uuid(),
    campaign: z.string(),
    until: instant,
    opened: z.boolean(),
    closed: z.boolean(),
  })
  .transform(withContent)
export type MyShow = z.infer<typeof myShowSchema>
export const myShowsSchema = z
  .object({ shows: rowsOf(myShowSchema) })
  .transform(({ shows }): MyShow[] => shows)

const liveShowSchema = base
  .extend({
    label: text,
    for_all: z.boolean(),
    keep: z.boolean(),
    people: z.array(z.object({ user_id: z.uuid(), state: z.enum(['waiting', 'open']) })),
  })
  .transform(withContent)
export type LiveShow = z.infer<typeof liveShowSchema>

const showPlayerSchema = z.object({
  user_id: z.uuid(),
  name: z.string().nullable(),
  character: z
    .object({ id: z.uuid(), name: z.string(), class_key: z.string().nullable() })
    .nullable(),
  absent: z.boolean(),
})
export type ShowPlayer = z.infer<typeof showPlayerSchema>

export const dmShowsSchema = z.object({
  now: instant,
  live: rowsOf(liveShowSchema),
  players: z.array(showPlayerSchema),
})
export type DmShows = z.infer<typeof dmShowsSchema>

const tableShowRowSchema = base.extend({ until: instant }).transform(withContent)
export type TableShowing = z.infer<typeof tableShowRowSchema>
export const tableShowSchema = tableShowRowSchema.nullable()

const shownItemSchema = base
  .extend({
    ...forWhom,
    keep: z.boolean(),
    episode: z.object({ number: z.number().int(), title: z.string() }).nullable(),
    label: text,
    /** With whom, for the DM alone. */
    people: z.array(z.object({ user_id: z.uuid(), name: z.string().nullable() })).default([]),
  })
  .transform(withContent)
export type ShownItem = z.infer<typeof shownItemSchema>
export const shownPageSchema = z.object({
  items: rowsOf(shownItemSchema),
  next_before: instant.nullable(),
})
export type ShownPage = z.infer<typeof shownPageSchema>
export const shownPageSize = 60

/** Read links are short: once something is no longer shown, its link soon stops working. */
export const shownSeconds = 300

/** A picture already in `shown-pictures`, ready to be shown. */
export type PreparedFile = ShownPicture

/** `lost`: it left and no answer came, so it is not known whether it was shown. */
export type ShowReason =
  'forbidden' | 'people' | 'gone' | 'quota' | 'rate' | 'offline' | 'unavailable' | 'lost'
export class ShowError extends Error {
  reason: ShowReason
  constructor(reason: ShowReason) {
    super(reason)
    this.name = 'ShowError'
    this.reason = reason
  }
}
const reasons: Record<string, ShowReason> = {
  Forbidden: 'forbidden',
  'People changed': 'people',
  Unavailable: 'gone',
  'Quota exceeded': 'quota',
  'Too many requests': 'rate',
}
/** The reason behind the server's message. */
export const showReason = (message: string): ShowReason => reasons[message] ?? 'unavailable'
