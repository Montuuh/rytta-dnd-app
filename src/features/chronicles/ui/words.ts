import type { TFunction } from 'i18next'
import type { Fact, Revision } from '../domain/chronicle'
import { dropCap } from '../domain/cover'

/** A status or milestone in words, with its certainty when it is not confirmed. */
export function factText(t: TFunction, fact: Pick<Fact, 'kind' | 'status' | 'body' | 'certainty'>) {
  const text =
    fact.kind === 'milestone' || fact.status === 'other' || fact.status === null
      ? fact.body
      : t(`chronicles.status.${fact.status}`)
  return fact.certainty === 'confirmed'
    ? text
    : t(`chronicles.withCertainty.${fact.certainty}`, { text })
}

/**
 * Who made a change. A change made through admin access reaches others without a name: it reads
 * as the DM's (security M1). Nobody left means the account is gone.
 */
export function authorName(t: TFunction, author: { name: string | null } | null) {
  return author ? (author.name ?? t('chronicles.theDm')) : t('chronicles.someone')
}

/** D2 A: an entry the DM erased; its content is gone. */
export const isRedacted = (snapshot: Record<string, unknown>) => snapshot.redacted === true

/** One line of a person's history: what changed, by its logged snapshot. */
export function revisionText(t: TFunction, revision: Revision, name: string) {
  const snap = revision.snapshot
  if (isRedacted(snap)) return t('chronicles.redacted')
  if (revision.kind === 'fact') {
    const text = factText(t, {
      kind: snap.kind === 'milestone' ? 'milestone' : 'status',
      status: (typeof snap.status === 'string' ? snap.status : null) as Fact['status'],
      body: typeof snap.body === 'string' ? snap.body : '',
      certainty: (typeof snap.certainty === 'string'
        ? snap.certainty
        : 'confirmed') as Fact['certainty'],
    })
    const verb =
      revision.action === 'delete' || revision.action === 'restore'
        ? revision.action
        : revision.action === 'create'
          ? 'create'
          : 'update'
    return t(`chronicles.rev.fact.${verb}`, { text })
  }
  if (revision.kind === 'note')
    return t(
      `chronicles.rev.note.${revision.action === 'delete' ? 'delete' : revision.action === 'restore' ? 'restore' : 'update'}`,
    )
  const verb =
    (['create', 'archive', 'unarchive', 'restore'] as const).find((v) => v === revision.action) ??
    'update'
  return t(`chronicles.rev.person.${verb}`, {
    name: typeof snap.name === 'string' ? snap.name : name,
  })
}

/** A summary on the cover's paper, with its drawn capital where the text takes one. */
export const proseClass = (text: string) => `cov-prose user-copy${dropCap(text) ? ' has-cap' : ''}`

/** A date and time in the reader's language. */
export const when = (iso: string, language: string) =>
  new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  )

/** A roll in a picker: its episode and, when it has one, its title. */
export const rollLabel = (t: TFunction, number: number, title: string | undefined) =>
  title ? t('chronicles.album.rollOption', { number, title }) : t('chronicles.ep', { number })
