import { Alert, Button, Loader, Paper, Stack, Text, Title } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Navigate, NavLink, Route, Routes, useParams } from 'react-router'
import { StaleLine, useCampaign } from '@/features/campaigns'
import { PageHead } from '@/shared/ui/page-head'
import { RefreshControl } from '@/shared/ui/refresh-control'
import { useChronicleAccess, useChronicles } from '../api'
import { playerView } from '../domain/chronicle'
import { AlbumPlace } from './album-place'
import { CastPlace } from './cast-place'
import './chronicles.css'

const places = ['book', 'threads', 'album', 'cast'] as const
type Place = (typeof places)[number]

/** RYT-213: Crónicas, with its four places. The cast and (RYT-009) the album are built. */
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
  // The DM previewing as a Player sees exactly what a Player would.
  const chronicle = query.data
    ? campaign.role === 'dm'
      ? query.data
      : playerView(query.data)
    : undefined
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
          <Route path="cast" element={<CastPlace chronicle={chronicle} />} />
          <Route path="album" element={<AlbumPlace chronicle={chronicle} />} />
          <Route path=":place" element={<PlannedPlace />} />
        </Routes>
      )}
    </Stack>
  )
}

function PlannedPlace() {
  const { t } = useTranslation()
  const { place } = useParams()
  if (place !== 'book' && place !== 'threads') return <Navigate to="../cast" replace />
  const known: Exclude<Place, 'cast' | 'album'> = place
  return (
    <Paper p="xl" className="chr-panel chr-planned">
      <Title order={2}>{t(`chronicles.place.${known}`)}</Title>
      <Text>{t(`chronicles.planned.${known}`)}</Text>
      <Text c="dimmed">{t('chronicles.planned.later')}</Text>
    </Paper>
  )
}
