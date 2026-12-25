import { Alert, Button, Stack, Text, Title } from '@mantine/core'
import { ChevronLeft, PenLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { NoteSlot } from '@/shared/ui/note-slot'
import type { Book } from '../domain/book'
import type { Chronicle } from '../domain/chronicle'
import { episodeView, type EpisodeView } from '../domain/cover'
import { chroniclesPath, placePath, writeEpisodePath } from '../domain/episode-route'
import { EpisodeDay } from './cover-pieces'
import { CoverSkeleton } from './cover-skeleton'
import { PictureImage } from './picture-thumb'
import { authorName, proseClass } from './words'

/** RYT-258 (H6 A): one episode's summary as a page of the book, for anyone to read or touch up. */
export function EpisodePage({
  chronicle,
  book,
  onRetry,
}: {
  chronicle: Chronicle
  book: Book | 'loading' | 'error'
  onRetry: () => void
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const { chapterId = '' } = useParams()
  const view = episodeView(book, chronicle.episodes, chapterId)
  return (
    <div className="cov-episode">
      <div className="cov-episode-bar">
        <Link to={chroniclesPath(campaign.id)} className="quiet-word">
          <ChevronLeft size={18} aria-hidden="true" />
          {t('chronicles.place.cover')}
        </Link>
        <NoteSlot place="head" />
        {view.kind === 'ready' && (
          <Button
            component={Link}
            to={writeEpisodePath(campaign.id, { chapterId })}
            variant="default"
            leftSection={<PenLine size={18} aria-hidden="true" />}
          >
            {view.told || view.entry.episode === null
              ? t('cover.edit')
              : t('cover.tell', { number: view.entry.episode })}
          </Button>
        )}
      </div>
      {view.kind === 'loading' && <CoverSkeleton />}
      {view.kind === 'missing' && <Text>{t('cover.gone')}</Text>}
      {view.kind === 'error' && (
        <Alert color="red" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t('chronicles.loadError.book')}</Text>
            <Button size="sm" variant="default" onClick={onRetry}>
              {t('common.retry')}
            </Button>
          </Stack>
        </Alert>
      )}
      {view.kind === 'ready' && typeof book !== 'string' && (
        <EpisodeSheet view={view} chronicle={chronicle} book={book} />
      )}
    </div>
  )
}

function EpisodeSheet({
  view,
  chronicle,
  book,
}: {
  view: Extract<EpisodeView, { kind: 'ready' }>
  chronicle: Chronicle
  book: Book
}) {
  const { t, i18n } = useTranslation()
  const campaign = useCampaign()
  const { entry, told, touched } = view
  return (
    <article aria-labelledby="cov-episode-title">
      {entry.cover && (
        <span className="cov-plate">
          <PictureImage path={entry.cover.full_path} alt={entry.cover.alt} eager />
        </span>
      )}
      <header>
        {entry.episode !== null && <p>{t('cover.episode', { number: entry.episode })}</p>}
        <Title order={1} id="cov-episode-title" className="user-copy">
          {entry.title || t('chronicles.episodes.untitled')}
        </Title>
        {entry.episode !== null && (
          <EpisodeDay number={entry.episode} chronicle={chronicle} book={book} dateStyle="long" />
        )}
      </header>
      {told ? (
        <>
          <p className={proseClass(entry.summary)}>{entry.summary}</p>
          <p className="cov-by">
            {t('cover.startedBy', { name: authorName(t, entry.authors[0] ?? null) })}
            {touched.length > 0 &&
              ` ${t('cover.touchedBy', {
                count: touched.length,
                names: new Intl.ListFormat(i18n.language).format(
                  touched.map((author) => authorName(t, author)),
                ),
              })}`}
          </p>
        </>
      ) : (
        <p className="cov-by">{t('cover.notTold')}</p>
      )}
      <Link className="cov-quiet quiet-word" to={`${placePath(campaign.id, 'book')}?c=${entry.id}`}>
        {entry.written ? t('cover.readChapter') : t('cover.wholeChapter')}
      </Link>
    </article>
  )
}
