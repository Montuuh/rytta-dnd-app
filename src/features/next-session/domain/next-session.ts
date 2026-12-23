import { z } from 'zod'

/** RYT-263: the next session as `get_next_session` answers it. Every write answers the same. */

const instant = z.iso.datetime({ offset: true })
const day = z.iso.date()
/** The hour on the wall where it is played. */
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const answerSchema = z.enum(['yes', 'no'])
export type Answer = z.infer<typeof answerSchema>

const nextDateSchema = z.object({
  id: z.uuid(),
  revision: z.number().int(),
  /** Rises only when the calendar day changes: an answer belongs to one of them. */
  day_revision: z.number().int(),
  day_set_at: instant,
  starts_at: instant,
  updated_at: instant,
  over_at: instant,
  time_zone: z.string().min(1),
  day,
  time,
  place: z.string(),
  note: z.string(),
  moved_from: day.nullable(),
  answers_open: z.boolean(),
  /** For the DM alone. */
  started: z.boolean().optional(),
})
export type NextDate = z.infer<typeof nextDateSchema>

const nextPersonSchema = z.object({
  me: z.boolean(),
  /** For the DM, and for oneself. */
  user_id: z.uuid().nullable(),
  /** The username of whoever has no character; null with one, and for whoever has neither. */
  name: z.string().nullable(),
  character: z
    .object({
      id: z.uuid(),
      name: z.string(),
      class_key: z.string().nullable(),
      /** For the DM alone. */
      absent: z.boolean().optional(),
    })
    .nullable(),
  answer: answerSchema.nullable(),
  note: z.string(),
})
export type NextPerson = z.infer<typeof nextPersonSchema>

const lastDateSchema = z.object({ day, time, time_zone: z.string().min(1), place: z.string() })
export type LastDate = z.infer<typeof lastDateSchema>

export const nextSessionSchema = z.object({
  now: instant,
  dm: z.boolean(),
  can_answer: z.boolean(),
  next: nextDateSchema.nullable(),
  people: z.array(nextPersonSchema),
  last: lastDateSchema.nullable(),
})
export type NextSession = z.infer<typeof nextSessionSchema>

export const placeMax = 80
export const noteMax = 300
export const answerNoteMax = 80

/** A date as the DM writes it: a day and an hour in one zone, never an instant. */
export const dateDraftSchema = z.object({
  day,
  time,
  zone: z.string().min(1).max(64),
  place: z.string().max(placeMax),
  note: z.string().max(noteMax),
})
export type DateDraft = z.infer<typeof dateDraftSchema>

/** What the close keeps until it is saved, with the request its retries repeat. */
export const closeNextSchema = z.object({ draft: dateDraftSchema, requestId: z.uuid() })
export type CloseNext = z.infer<typeof closeNextSchema>

export type NextSessionReason =
  'stale' | 'closed' | 'date' | 'many' | 'forbidden' | 'offline' | 'unavailable'

export class NextSessionError extends Error {
  reason: NextSessionReason
  constructor(reason: NextSessionReason) {
    super(reason)
    this.name = 'NextSessionError'
    this.reason = reason
  }
}

const reasons: Record<string, NextSessionReason> = {
  'Stale revision': 'stale',
  'Answers closed': 'closed',
  'Invalid date': 'date',
  'Too many requests': 'many',
  Forbidden: 'forbidden',
}
/** The reason behind the server's message. */
export const nextSessionReason = (message: string): NextSessionReason =>
  reasons[message] ?? 'unavailable'
