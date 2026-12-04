import { useState } from 'react'
import { Alert, Button, Loader, Paper, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Navigate, NavLink, Route, Routes, useNavigate } from 'react-router'
import { StaleLine, useCampaign } from '@/features/campaigns'
import { PageHead } from '@/shared/ui/page-head'
import { RefreshControl } from '@/shared/ui/refresh-control'
import { useChronicleAccess, useChronicles } from '../api'
import { latestEpisode, playerView } from '../domain/chronicle'
import { AlbumPlace } from './album-place'
import { BookPlace } from './book-place'
import { CastPlace } from './cast-place'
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
  // Cast and Threads share the moment of the story (RYT-214 H2); null follows the latest episode.
  const [picked, setPicked] = useState<number | null>(null)
  // The DM previewing as a Player sees exactly what a Player would.
  const chronicle = query.data
    ? campaign.role === 'dm'
      ? query.data
      : playerView(query.data)
    : undefined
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
        <Loader aria-label={t('common.loading')} />
      ) : !chronicle ? (
        <Alert color="red" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t('chronicles.error')}</Text>
            <Button size="sm" variant="default" onClick={() => void query.refetch()}>
              {t('common.retry')}
            </Button>
          </Stack>
        </Alert>
      ) : (
        <Routes>
          <Route index element={<Navigate to="cast" replace />} />
          <Route path="cast" element={<CastPlace chronicle={chronicle} {...moment(chronicle)} />} />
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
      )}
    </Stack>
  )
}
