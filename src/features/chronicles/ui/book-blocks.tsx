import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { BookLetter, BookMilestone, BookProphecy, BookRoll, Die } from '../domain/book'
import type { Fact, Person } from '../domain/chronicle'
import type { Plot, Thread, ThreadKind } from '../domain/threads'
import { dashes } from './thread-words'
import { Monogram } from './monogram'
import { withMinus } from '@/shared/lib/signed'

/** RYT-217: the special blocks of a chapter, each in its own book form (B1 A). Shared by the page
 * and the editor; the editor puts its fields in `children` or in place of the read text. */

/** What the special blocks read from the chronicle and the map, as the viewer may see it. */
export type WorldContext = {
  episode: number | null
  plots: ReadonlyMap<string, Plot>
  facts: ReadonlyMap<string, { fact: Fact; person: Person }>
  threads: readonly Thread[]
  kinds: ReadonlyMap<string, ThreadKind>
  /** People whose world changed in this chapter's episode: their mentions carry a mark (B13). */
  changed: ReadonlySet<string>
  /** Marking a prophecy fulfilled asks the episode (B3); undoing reopens it. */
  onFulfil?: (plot: Plot) => void
  onReopen?: (plot: Plot) => void
  /** "Open in Hilos" at an episode (B6). */
  onThreads?: (episode: number) => void
}

export function Dialogue({
  person,
  children,
  speaker,
}: {
  person: Person | undefined
  children: ReactNode
  /** While writing, the speaker is a control instead of a name. */
  speaker?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className="chr-book-say">
      {person ? (
        <Monogram person={person} large />
      ) : (
        <span className="chr-mono is-large chr-book-say-nobody" aria-hidden="true" />
      )}
      <div>
        {speaker ?? (
          <span className="chr-book-say-who user-copy">
            {person?.name ?? t('book.dialogue.nobody')}
          </span>
        )}
        <q className="chr-book-say-line">{children}</q>
      </div>
    </div>
  )
}

export function Letter({
  attrs,
  children,
  heading,
  signature,
}: {
  attrs: BookLetter['attrs']
  children: ReactNode
  heading?: ReactNode
  signature?: ReactNode
}) {
  return (
    <div className="chr-book-letter">
      {heading ??
        (attrs.heading?.trim() ? (
          <span className="chr-book-letter-from user-copy">{attrs.heading}</span>
        ) : null)}
      <div className="chr-book-letter-text">{children}</div>
      {signature ??
        (attrs.signature?.trim() ? (
          <span className="chr-book-letter-sign user-copy">{attrs.signature}</span>
        ) : null)}
    </div>
  )
}

const CardGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="chr-book-card-glyph">
    <rect x="6" y="3" width="12" height="18" rx="2" fill="none" stroke="currentColor" />
    <path
      d="M12 8l1.5 3 3 .5-2.2 2 .6 3-2.9-1.5L9.1 16.5l.6-3-2.2-2 3-.5Z"
      fill="none"
      stroke="currentColor"
    />
  </svg>
)

/** A prophecy or tarot card: the plot thread it shows, open until someone marks it fulfilled. */
export function ProphecyCard({
  attrs,
  world,
  card,
}: {
  attrs: BookProphecy['attrs']
  world: WorldContext | undefined
  /** While writing, the card's name is a field. */
  card?: ReactNode
}) {
  const { t } = useTranslation()
  const plot = world?.plots.get(attrs.plot)
  const title = attrs.card?.trim()
  const done = plot?.closed_episode != null
  // A named card reads folded: its name and state, the text on a tap (round ten, L4 A). While
  // writing, or without a name, the text shows.
  const folds = card === undefined && Boolean(title)
  const [open, setOpen] = useState(false)
  const textId = useId()
  return (
    <div
      className={`chr-book-card${done ? ' is-done' : ''}`}
      role="group"
      data-plot={attrs.plot}
      aria-label={title ? t('book.prophecy.named', { title }) : t('book.prophecy.label')}
    >
      {card ?? (title ? <span className="chr-book-card-name user-copy">{title}</span> : null)}
      <CardGlyph />
      {plot ? (
        <>
          {folds && (
            <button
              type="button"
              className="chr-book-link chr-book-card-toggle"
              aria-expanded={open}
              aria-controls={textId}
              onClick={() => setOpen((shown) => !shown)}
            >
              {t(open ? 'book.prophecy.hide' : 'book.prophecy.read')}
            </button>
          )}
          <blockquote id={textId} className="user-copy" hidden={folds && !open}>
            {plot.body}
          </blockquote>
          {done ? (
            <>
              <span className="chr-book-card-stamp">
                {t('book.prophecy.fulfilled', { episode: plot.closed_episode })}
              </span>
              {world?.onReopen && (
                <button
                  type="button"
                  className="chr-book-link"
                  onClick={() => world.onReopen?.(plot)}
                >
                  {t('book.prophecy.reopen')}
                </button>
              )}
            </>
          ) : (
            <>
              <span className="chr-book-card-state">
                {t('book.prophecy.open', { episode: plot.from_episode })}
              </span>
              {world?.onFulfil && (
                <button
                  type="button"
                  className="chr-book-link"
                  onClick={() => world.onFulfil?.(plot)}
                >
                  {t('book.prophecy.fulfil')}
                </button>
              )}
            </>
          )}
        </>
      ) : (
        <span className="chr-book-card-state">{t('book.prophecy.missing')}</span>
      )}
    </div>
  )
}

/** The die's outline for its number of faces, with the result written in it. */
export function DieFace({ die, value }: { die: Die; value: ReactNode }) {
  const shape =
    die === 4
      ? 'M30 5 56 52H4Z'
      : die === 6
        ? 'M8 8h44v44H8Z'
        : die === 8
          ? 'M30 3 56 30 30 57 4 30Z'
          : die === 10 || die === 100
            ? 'M30 3 55 24 30 57 5 24Z'
            : die === 12
              ? 'M30 3 55 21 46 52H14L5 21Z'
              : 'M30 3 55 17v26L30 57 5 43V17Z'
  return (
    <svg viewBox="0 0 60 60" className="chr-book-die" aria-hidden="true">
      <path d={shape} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <text x="30" y={die === 4 ? 44 : 37} textAnchor="middle">
        {value}
      </text>
    </svg>
  )
}

/** A roll: the die with the result, what was rolled and by whom, and what was at stake (B4). */
export function Roll({
  attrs,
  person,
  children,
  fields,
}: {
  attrs: BookRoll['attrs']
  person: Person | undefined
  children: ReactNode
  /** While writing, the die, result and check are controls. */
  fields?: ReactNode
}) {
  const { t } = useTranslation()
  const natural =
    attrs.natural === attrs.die && attrs.die === 20
      ? t('book.roll.nat20')
      : attrs.natural === 1 && attrs.die === 20
        ? t('book.roll.nat1')
        : attrs.natural
          ? t('book.roll.natural', { value: attrs.natural })
          : null
  const line = [person?.name, attrs.check?.trim(), t('book.roll.die', { die: attrs.die }), natural]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="chr-book-roll">
      <DieFace die={attrs.die} value={attrs.result} />
      <div className="chr-book-roll-what">
        {fields}
        <div className="chr-book-roll-stake">{children}</div>
        {!fields && (
          <small className="user-copy">
            <span className="visually-hidden">
              {t('book.roll.result', { value: withMinus(attrs.result) })} ·{' '}
            </span>
            {line}
          </small>
        )}
      </div>
    </div>
  )
}

/** A milestone of someone's life line, set as an ornament across the page (B5). */
export function Milestone({
  attrs,
  world,
  name,
}: {
  attrs: BookMilestone['attrs']
  world: WorldContext | undefined
  name?: (person: Person) => ReactNode
}) {
  const { t } = useTranslation()
  const found = world?.facts.get(attrs.fact)
  return (
    <div className="chr-book-milestone" role="note">
      <span>
        {found ? (
          <>
            {name ? name(found.person) : found.person.name}{' '}
            <span className="user-copy">{found.fact.body}</span>
            <small>{t('book.milestone.since', { episode: found.fact.from_episode })}</small>
          </>
        ) : (
          <small>{t('book.milestone.missing')}</small>
        )}
      </span>
    </div>
  )
}

/** The threads that changed in the chapter's episode: a small map and the same as a list (B6). */
export function ChapterThreads({
  world,
  people,
}: {
  world: WorldContext | undefined
  people: ReadonlyMap<string, Person>
}) {
  const { t } = useTranslation()
  const episode = world?.episode ?? null
  const changed =
    episode === null || !world
      ? []
      : world.threads.filter(
          (thread) =>
            (thread.from_episode === episode || thread.until_episode === episode) &&
            people.has(thread.from_person) &&
            people.has(thread.to_person),
        )
  const ids = [...new Set(changed.flatMap((thread) => [thread.from_person, thread.to_person]))]
  // The people on a wide ellipse, in the order they first appear in the list.
  const at = new Map(
    ids.map((id, i) => {
      const angle = (i / Math.max(ids.length, 1)) * Math.PI * 2 - Math.PI / 2
      return [id, { x: 180 + Math.cos(angle) * 140, y: 66 + Math.sin(angle) * 44 }] as const
    }),
  )
  const name = (id: string) => people.get(id)?.name ?? ''
  const line = (thread: Thread) => {
    const kind = world?.kinds.get(thread.kind_id)?.name ?? ''
    const ended = thread.until_episode === episode
    return t(ended ? 'book.threads.ended' : 'book.threads.started', {
      from: name(thread.from_person),
      to: name(thread.to_person),
      kind,
    })
  }
  return (
    <section className="chr-book-threadmap" aria-label={t('book.threads.title')}>
      <h4>{t('book.threads.title')}</h4>
      {changed.length === 0 ? (
        <p className="chr-book-threadmap-none">
          {episode === null ? t('book.threads.noEpisode') : t('book.threads.none', { episode })}
        </p>
      ) : (
        <>
          {ids.length > 1 && (
            <svg viewBox="0 0 360 132" aria-hidden="true">
              {changed.map((thread) => {
                const a = at.get(thread.from_person)!
                const b = at.get(thread.to_person)!
                const kind = world?.kinds.get(thread.kind_id)
                const ended = thread.until_episode === episode
                return (
                  <line
                    key={thread.id}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={kind?.colour ?? 'currentColor'}
                    strokeWidth={kind?.width ?? 2}
                    strokeDasharray={
                      ended ? '3 5' : kind ? dashes(kind.stroke, kind.width) : undefined
                    }
                    opacity={ended ? 0.55 : 1}
                  />
                )
              })}
              {ids.map((id) => {
                const p = at.get(id)!
                return (
                  <g key={id}>
                    <circle cx={p.x} cy={p.y} r="15" className="chr-book-threadmap-node" />
                    <text x={p.x} y={p.y + 4} textAnchor="middle">
                      {name(id).slice(0, 2)}
                    </text>
                  </g>
                )
              })}
            </svg>
          )}
          <ul>
            {changed.map((thread) => (
              <li key={thread.id} className="user-copy">
                {line(thread)}
              </li>
            ))}
          </ul>
        </>
      )}
      {episode !== null && world?.onThreads && (
        <button type="button" className="chr-book-link" onClick={() => world.onThreads?.(episode)}>
          {t('book.threads.open', { episode })}
        </button>
      )}
    </section>
  )
}
