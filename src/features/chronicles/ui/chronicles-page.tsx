import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Paper, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router'
import { StaleLine, useCampaign } from '@/features/campaigns'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { PageHead } from '@/shared/ui/page-head'
import { RefreshControl } from '@/shared/ui/refresh-control'
import { useChronicleAccess } from '../api'
import { useBook } from '../book-api'
import { playerBook } from '../domain/book'
import { latestEpisode, monograms } from '../domain/chronicle'
import { bookCounts, coverView } from '../domain/cover'
import { chroniclesAt, chroniclesPath, placePath } from '../domain/episode-route'
import { chronicleShelf, type CoverTab } from '../domain/shelf'
import { useLastSummary } from '../summary-api'
import { AlbumPlace } from './album-place'
import { BookPlace } from './book-place'
import { CastPlace } from './cast-place'
import { CoverPainting } from './cover-painting'
import { CoverPlace } from './cover-place'
import { CoverSkeleton } from './cover-skeleton'
import { EpisodePage } from './episode-page'
import { EpisodeWrite } from './episode-write'
import { EpisodesContext, type OpenEpisodes } from './episodes-context'
import { EpisodesSheet } from './episodes-sheet'
import { MonogramContext } from './monogram-context'
import { ThreadsPlace } from './threads-place'
import { useSeenChronicle } from './use-seen-chronicle'
import './chronicles.css'
import './cover.css'

/**
 * RYT-213, RYT-258: Crónicas opens on its cover and grows with the table: the book (RYT-216),
 * threads, the album and the cast show once they are in use. Every address opens its place.
 */
export function ChroniclesPage() {
  const { t } = useTranslation()
  const { open } = useChronicleAccess()
  if (!open)
    return (
      <Stack>
        <PageHead title={t('module.chronicles')} />
        <Paper p="xl">
          <Text>{t('chronicles.hiddenModule')}</Text>
        </Paper>
      </Stack>
    )
  return <Chronicles />
}

/** What a query holds, or why it holds nothing. */
const loaded = <T,>(query: { data: T | undefined; isError: boolean }) =>
  query.data !== undefined ? query.data : query.isError ? 'error' : 'loading'

function Chronicles() {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const navigate = useNavigate()
  const at = chroniclesAt(useLocation().pathname)
  const { query, chronicle, shelf } = useSeenChronicle()
  const reading = at === 'cover' || at === 'episode'
  const bookQuery = useBook(reading)
  const lastQuery = useLastSummary(at === 'cover')
  const book = useMemo(
    () =>
      bookQuery.data && campaign.role !== 'dm' && bookQuery.data.dm
        ? playerBook(bookQuery.data)
        : bookQuery.data,
    [bookQuery.data, campaign.role],
  )
  const [unfolded, setUnfolded] = useState(false)
  // Cast and Threads share the moment of the story (RYT-214 H2); null follows the latest episode.
  const [picked, setPicked] = useState<number | null>(null)
  const [sheet, setSheet] = useState<Parameters<OpenEpisodes>[0] | 'moment' | null>(null)
  const openEpisodes: OpenEpisodes = (from) => setSheet(from ?? 'moment')
  const people = chronicle?.people
  const letters = useMemo(() => monograms(people ?? []), [people])
  const moment = (shown: NonNullable<typeof chronicle>) => {
    const latest = latestEpisode(shown)
    return {
      latest,
      episode: Math.min(picked ?? latest, latest),
      onEpisode: (episode: number) => setPicked(episode >= latest ? null : episode),
    }
  }

  const bookState = loaded({ data: book, isError: bookQuery.isError })
  const { tabs, steps } = chronicleShelf({
    shelf,
    book: typeof bookState === 'string' ? bookState : bookCounts(bookState),
    current: at === 'episode' ? 'cover' : at,
    episodes: chronicle ? latestEpisode(chronicle) : 1,
  })
  const view = coverView({
    book: chronicle && shelf !== 'loading' ? bookState : query.isError ? 'error' : 'loading',
    last: loaded(lastQuery),
    episodes: chronicle?.episodes ?? [],
    steps,
    places: tabs.length,
    unfolded,
  })
  const retry = () => {
    void query.refetch()
    if (reading) void bookQuery.refetch()
  }

  return (
    <Stack gap="lg">
      {at === 'cover' ? (
        <CoverPainting view={view} />
      ) : at === 'episode' ? null : (
        <PageHead
          title={t('module.chronicles')}
          refresh={
            <RefreshControl
              onRefresh={() => void query.refetch()}
              fetching={query.isFetching}
              updatedAt={query.dataUpdatedAt}
            />
          }
        />
      )}
      {at !== 'episode' && <Places tabs={tabs} at={at} waiting={shelf === 'loading'} />}
      <StaleLine queries={[query]} />
      {query.isPending ? (
        reading ? (
          <CoverSkeleton />
        ) : (
          // m7: the shape of what loads, not a lone spinner.
          <div className="chr-loading" role="status" aria-label={t('common.loading')}>
            <Skeleton className="chr-loading-bar" />
            <div className="chr-loading-rows">
              {[0, 1, 2, 3, 4].map((row) => (
                <Skeleton key={row} className="chr-loading-row" />
              ))}
            </div>
          </div>
        )
      ) : !chronicle ? (
        <Alert color="red" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t(`chronicles.loadError.${at === 'episode' ? 'book' : at}`)}</Text>
            <Button size="sm" variant="default" onClick={retry}>
              {t('common.retry')}
            </Button>
          </Stack>
        </Alert>
      ) : (
        <MonogramContext value={letters}>
          <EpisodesContext value={openEpisodes}>
            <Routes>
              <Route
                index
                element={
                  <CoverPlace
                    view={view}
                    chronicle={chronicle}
                    book={book}
                    queries={[bookQuery, lastQuery]}
                    onRetry={retry}
                    onUnfold={() => setUnfolded(true)}
                  />
                }
              />
              <Route
                path="cast"
                element={<CastPlace chronicle={chronicle} {...moment(chronicle)} />}
              />
              <Route
                path="threads"
                element={<ThreadsPlace chronicle={chronicle} {...moment(chronicle)} />}
              />
              <Route path="album" element={<AlbumPlace chronicle={chronicle} />} />
              <Route
                path="book"
                element={
                  <BookPlace
                    chronicle={chronicle}
                    latest={moment(chronicle).latest}
                    onThreads={(episode) => {
                      moment(chronicle).onEpisode(episode)
                      void navigate(placePath(campaign.id, 'threads'))
                    }}
                  />
                }
              />
              <Route
                path="episode/:chapterId"
                element={<EpisodePage chronicle={chronicle} book={bookState} onRetry={retry} />}
              />
              <Route path="episode/:chapterId/write" element={<EpisodeWrite />} />
              <Route path="*" element={<Navigate to={chroniclesPath(campaign.id)} replace />} />
            </Routes>
            <EpisodesSheet
              chronicle={chronicle}
              opened={sheet !== null}
              episode={
                typeof sheet === 'object' && sheet ? sheet.episode : moment(chronicle).episode
              }
              onClose={() => setSheet(null)}
              onPick={
                typeof sheet === 'object' && sheet ? sheet.onPick : moment(chronicle).onEpisode
              }
            />
          </EpisodesContext>
        </MonogramContext>
      )}
    </Stack>
  )
}

/** The places in use, as `chronicleShelf` lists them; while that is unknown their row keeps its room. */
function Places({ tabs, at, waiting }: { tabs: CoverTab[]; at: CoverTab; waiting: boolean }) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const row = useRef<HTMLElement>(null)
  // With larger text the row scrolls inside itself: the current place is brought into view.
  useEffect(() => {
    const nav = row.current
    const current = nav?.querySelector<HTMLElement>('[aria-current]')
    if (!nav || !current) return
    const [box, tab] = [nav.getBoundingClientRect(), current.getBoundingClientRect()]
    if (tab.right > box.right) nav.scrollLeft += tab.right - box.right
    else if (tab.left < box.left) nav.scrollLeft -= box.left - tab.left
  }, [at, tabs.length])
  if (tabs.length === 0)
    return waiting ? (
      <div className="ink-segments chr-places is-waiting" aria-hidden="true" />
    ) : null
  return (
    <nav ref={row} className="ink-segments chr-places" aria-label={t('chronicles.places')}>
      {tabs.map((place) => (
        <NavLink
          key={place}
          end={place === 'cover'}
          to={place === 'cover' ? chroniclesPath(campaign.id) : placePath(campaign.id, place)}
        >
          {t(`chronicles.place.${place}`)}
        </NavLink>
      ))}
    </nav>
  )
}
