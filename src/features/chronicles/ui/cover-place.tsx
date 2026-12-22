import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Stack, Text, VisuallyHidden } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { StaleLine, useCampaign, type LoadedQuery } from '@/features/campaigns'
import { usePhone } from '@/shared/ui/use-viewport'
import type { Book } from '../domain/book'
import type { Chronicle } from '../domain/chronicle'
import {
  tickedSince,
  type CoverView,
  type RecapEntry,
  type Step,
  type StepName,
  type ToldEntry,
} from '../domain/cover'
import { entryPath } from '../domain/episode-route'
import { EpisodeDay, FoldedText } from './cover-pieces'
import { CoverSkeleton } from './cover-skeleton'
import { EpisodeThread, FirstSteps, UntoldKnot } from './cover-thread'
import { PictureImage } from './picture-thumb'
import { authorName, proseClass } from './words'

/**
 * RYT-258 (H1 A): the cover under the painting, "La última vez" and the episodes threaded below it;
 * from a tablet on, the two pages of an open book. It draws what `coverView` returns.
 */
export function CoverPlace({
  view,
  chronicle,
  book,
  queries,
  onRetry,
  onUnfold,
}: {
  view: CoverView
  chronicle: Chronicle
  book: Book | undefined
  queries: LoadedQuery[]
  onRetry: () => void
  onUnfold: () => void
}) {
  const { t } = useTranslation()
  const right = useRef<HTMLElement>(null)
  const ticked = useTicked(view.kind === 'ready' ? view.steps : undefined)
  // The first episode that unfolds takes the focus from the button that leaves with them.
  const unfoldedAt = useRef<number | null>(null)
  useEffect(() => {
    if (unfoldedAt.current === null) return
    const entry = right.current?.querySelectorAll('.cov-part .cov-entry')[unfoldedAt.current]
    entry?.querySelector<HTMLElement>('a, button')?.focus()
    unfoldedAt.current = null
  })
  if (view.kind === 'loading') return <CoverSkeleton />
  if (view.kind === 'error' || !book)
    return (
      <Alert color="red" role="alert">
        <Stack gap="xs" align="flex-start">
          <Text size="sm">{t('chronicles.loadError.cover')}</Text>
          <Button size="sm" variant="default" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        </Stack>
      </Alert>
    )
  const { last, steps, lead, pending, parts, hidden, detailed, tell } = view
  const first = Boolean(last || steps)
  const second = Boolean(pending || parts.length > 0)
  return (
    <div className="cov-body">
      <StaleLine queries={queries} />
      <VisuallyHidden role="status">
        {ticked.map((name) => `${t(`cover.step.${name}`)}: ${t('cover.step.done')}`).join('. ')}
      </VisuallyHidden>
      <div className={`cov-spread${first && second ? ' is-open' : ''}`}>
        {first && (
          <div className="cov-page">
            {last && <LastTime entry={last} chronicle={chronicle} book={book} />}
            {steps && <FirstSteps steps={steps} lead={lead} tell={tell} />}
          </div>
        )}
        {second && (
          <section ref={right} className="cov-page" aria-labelledby="cov-earlier">
            <VisuallyHidden component="h2" id="cov-earlier">
              {t('cover.earlierEpisodes')}
            </VisuallyHidden>
            {pending && (
              <ol className="cov-thread cov-pending">
                <UntoldKnot entry={pending} />
              </ol>
            )}
            <EpisodeThread parts={parts} detailed={detailed} />
            {hidden > 0 && (
              <Button
                variant="default"
                className="cov-more"
                onClick={() => {
                  unfoldedAt.current =
                    right.current?.querySelectorAll('.cov-part .cov-entry').length ?? null
                  onUnfold()
                }}
              >
                {t('cover.earlier', { count: hidden })}
              </Button>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

/**
 * The steps someone finished while the cover is open, for a polite announcement. Undefined is a
 * cover that has not loaded: its first list is not news.
 */
function useTicked(steps: Step[] | null | undefined): StepName[] {
  const [before, setBefore] = useState(steps)
  const [ticked, setTicked] = useState<StepName[]>([])
  if (steps !== undefined && steps !== before) {
    const next = before === undefined ? [] : tickedSince(before, steps)
    setBefore(steps)
    if (next.length > 0) setTicked(next)
  }
  return ticked
}

function LastTime({
  entry,
  chronicle,
  book,
}: {
  entry: ToldEntry | RecapEntry
  chronicle: Chronicle
  book: Book
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const phone = usePhone()
  const heading = <h2 id="cov-last">{t('cover.lastTime')}</h2>
  if (entry.kind === 'recap')
    return (
      <section className="cov-last" aria-labelledby="cov-last">
        <div className="cov-last-head">{heading}</div>
        <FoldedText text={entry.text} className={proseClass(entry.text)} />
      </section>
    )
  return (
    <section className="cov-last" aria-labelledby="cov-last">
      <div className="cov-last-head">
        {heading}
        {entry.episode !== null && (
          <span className="cov-last-when">
            {t('cover.episode', { number: entry.episode })}
            <EpisodeDay number={entry.episode} chronicle={chronicle} book={book} />
          </span>
        )}
      </div>
      {!phone && entry.cover && (
        <span className="cov-plate">
          <PictureImage path={entry.cover.full_path} alt="" eager />
        </span>
      )}
      <h3>
        <Link to={entryPath(campaign.id, entry)!} className="user-copy">
          {entry.title || t('chronicles.episodes.untitled')}
        </Link>
      </h3>
      <p className={proseClass(entry.summary)}>{entry.summary}</p>
      <p className="cov-by">
        {t('cover.toldBy', { name: authorName(t, entry.authors[0] ?? null) })}
      </p>
    </section>
  )
}
