import { useMemo, useState } from 'react'
import { Alert, Button, Paper, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router'
import { StaleLine, useCampaign } from '@/features/campaigns'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { PageHead } from '@/shared/ui/page-head'
import { RefreshControl } from '@/shared/ui/refresh-control'
import { useChronicleAccess, useChronicles } from '../api'
import { latestEpisode, monograms, playerView } from '../domain/chronicle'
import { AlbumPlace } from './album-place'
import { BookPlace } from './book-place'
import { CastPlace } from './cast-place'
import { EpisodesContext, type OpenEpisodes } from './episodes-context'
import { EpisodesSheet } from './episodes-sheet'
import { MonogramContext } from './monogram-context'
import { ThreadsPlace } from './threads-place'
import './chronicles.css'

const places = ['book', 'threads', 'album', 'cast'] as const

/** RYT-213: Crónicas, with its four places: the book (RYT-216), threads, the album and the cast. */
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

function Chronicles() {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const query = useChronicles()
  const navigate = useNavigate()
  const location = useLocation()
  const place = places.find((name) => location.pathname.includes(`/chronicles/${name}`)) ?? 'cast'
  // Cast and Threads share the moment of the story (RYT-214 H2); null follows the latest episode.
  const [picked, setPicked] = useState<number | null>(null)
  const [sheet, setSheet] = useState<Parameters<OpenEpisodes>[0] | 'moment' | null>(null)
  const openEpisodes = useMemo<OpenEpisodes>(() => (from) => setSheet(from ?? 'moment'), [])
  // The DM previewing as a Player sees exactly what a Player would.
  const chronicle = query.data
    ? campaign.role === 'dm'
      ? query.data
      : playerView(query.data)
    : undefined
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
  return (
    <Stack gap="lg">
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
      <nav className="ink-segments chr-places" aria-label={t('chronicles.places')}>
        {places.map((place) => (
          <NavLink key={place} to={`/campaign/${campaign.id}/chronicles/${place}`}>
            {t(`chronicles.place.${place}`)}
          </NavLink>
        ))}
      </nav>
      <StaleLine queries={[query]} />
      {query.isPending ? (
        // m7: the shape of what loads, not a lone spinner.
        <div className="chr-loading" role="status" aria-label={t('common.loading')}>
          <Skeleton className="chr-loading-bar" />
          <div className="chr-loading-rows">
            {[0, 1, 2, 3, 4].map((row) => (
              <Skeleton key={row} className="chr-loading-row" />
            ))}
          </div>
        </div>
      ) : !chronicle ? (
        <Alert color="red" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t(`chronicles.loadError.${place}`)}</Text>
            <Button size="sm" variant="default" onClick={() => void query.refetch()}>
              {t('common.retry')}
            </Button>
          </Stack>
        </Alert>
      ) : (
        <MonogramContext value={letters}>
          <EpisodesContext value={openEpisodes}>
            <Routes>
              <Route index element={<Navigate to="cast" replace />} />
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
                      void navigate(`/campaign/${campaign.id}/chronicles/threads`)
                    }}
                  />
                }
              />
              <Route path="*" element={<Navigate to="../cast" replace />} />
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
