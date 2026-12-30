import { Suspense, useEffect, useMemo, useState, type ComponentType } from 'react'
import { Alert, Button, Group, Paper, SegmentedControl, Stack, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ListOrdered, SlidersHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '@/features/auth'
import { EmptyPage } from '@/shared/ui/empty-page'
import { PageHead } from '@/shared/ui/page-head'
import { PartBoundary } from '@/shared/ui/part-boundary'
import {
  QueryFeedback,
  showsData,
  StaleLine,
  useCampaign,
  useCampaignView,
} from '@/features/campaigns'
import { charactersQuery } from '@/features/characters'
import { combatStateQuery, encountersQuery, useCombatRealtime } from '../api'
import { isLive, previewAsPlayer, type CombatState, type EncounterStatus } from '../domain/combat'
import { DmConsole } from './dm-console'
import { EncounterGroup, EncounterList } from './encounter-list'
import { useFreshness } from './helpers'
import { rememberEncounter } from './last-encounter'
import { TableDisplay } from './table-display'
import '@/shared/ui/page-card.css'
import '@/shared/ui/rows.css'
import './combat.css'

/** The viewer as the screens see it: DM (not previewing), or a Player (real or previewed). */
function useCombatViewer() {
  const { state } = useAuth()
  const campaign = useCampaign()
  const { playerPreview, previewUserId } = useCampaignView()
  const userId = state.user!.id
  const dm = campaign.role === 'dm'
  const preview = playerPreview
  const previewCharacters = useQuery({
    ...charactersQuery(userId, campaign.id, previewUserId ?? undefined),
    enabled: preview && Boolean(previewUserId),
  })
  const ownIds = useMemo(
    () => new Set((previewCharacters.data ?? []).map((c) => c.id)),
    [previewCharacters.data],
  )
  /** A DM previewing a Player gets a presentation-only Player projection of the DM data. */
  const project = (data: CombatState | undefined) =>
    data && preview && data.viewer?.role === 'dm' ? previewAsPlayer(data, ownIds) : data
  // Players (and a DM previewing one) reach combat only when the DM opened the module (ADR 012).
  const enabled = (campaign.player_modules ?? []).includes('combat')
  return { userId, campaignId: campaign.id, dm, enabled, project }
}

/** Same presentation as the other modules a DM has not opened yet. RLS still governs reads. */
function HiddenCombat() {
  const { t } = useTranslation()
  return (
    <Stack className="combat-page">
      <PageHead title={t('module.combat')} />
      <Paper p="xl">
        <Text>{t('combat.hiddenModule')}</Text>
      </Paper>
    </Stack>
  )
}

/** One combat projection: the own role's (or the table's) state with its freshness. */
function useCombatState(encounterId: string | null, asTable = false, enabled = true) {
  const { userId, campaignId, project } = useCombatViewer()
  const query = useQuery({ ...combatStateQuery(userId, campaignId, encounterId, asTable), enabled })
  const stale = useFreshness(query.dataUpdatedAt, query.isError && query.data !== undefined)
  return {
    query,
    data: project(query.data),
    stale,
    updatedAt: query.dataUpdatedAt,
    /** Resolves true when the refetch worked (the connection banner shows the outcome). */
    retry: async () => !(await query.refetch()).isError,
  }
}

export function CombatPage() {
  const { t } = useTranslation()
  const { dm, enabled, campaignId } = useCombatViewer()
  if (!dm && !enabled) return <HiddenCombat />
  if (dm)
    return (
      <Stack gap="lg" className="combat-page">
        <PageHead title={t('combat.title')} description={t('combat.intro.dm')} compactOnPhone />
        <EncounterList campaignId={campaignId} />
        <Text size="xs" c="dimmed">
          {t('combat.srd')}
        </Text>
      </Stack>
    )
  return <PlayerCombat />
}

/**
 * Players have one combat screen: the table view of the live encounter. When the fight they were
 * watching ends, the same screen turns into its summary until a new fight starts.
 */
function PlayerCombat() {
  const { t } = useTranslation()
  const { userId, campaignId } = useCombatViewer()
  const { query, data, stale, retry, updatedAt } = useCombatState(null)
  const connected = useCombatRealtime(campaignId, true)
  const history = useQuery(encountersQuery(userId, campaignId))
  const encounter = data?.encounter
  const [watched, setWatched] = useState<string | null>(null)
  if (encounter && isLive(encounter.status) && watched !== encounter.id) setWatched(encounter.id)
  if (data && encounter && (isLive(encounter.status) || encounter.id === watched))
    return (
      <TableDisplay
        campaignId={campaignId}
        state={data}
        stale={stale}
        connected={connected}
        retry={retry}
        updatedAt={updatedAt}
      />
    )
  const ended = (history.data ?? []).filter((e) => e.status === 'ended')
  return (
    <Stack gap="lg" className="combat-page">
      <PageHead title={t('combat.title')} description={t('combat.intro.player')} />
      <StaleLine queries={[query, history]} />
      <QueryFeedback
        pending={query.isPending}
        error={!showsData(query)}
        cause={query.error}
        retry={retry}
      />
      {query.data && (
        <EmptyPage
          painting="empty-pages/combat"
          title={t('combat.none.title')}
          text={t('combat.none.body')}
        />
      )}
      {ended.length > 0 && <EncounterGroup title={t('combat.list.history')} items={ended} />}
      <StaleLine queries={[history]} missing text={t('combat.list.historyMissing')} />
    </Stack>
  )
}

function NotFound() {
  const { t } = useTranslation()
  return (
    <Stack gap="md">
      <Alert color="yellow" role="alert">
        {t('combat.notFound')}
      </Alert>
      <Group>
        <Button
          component={Link}
          to=".."
          relative="path"
          variant="default"
          leftSection={<ArrowLeft size={16} aria-hidden="true" />}
        >
          {t('combat.back')}
        </Button>
      </Group>
    </Stack>
  )
}

/** `short` is what its button shows where there is no room for its whole name. */
type ProjectionAction = ComponentType<{ campaignId: string; short?: string }>
/** RYT-282: the map of the fight; it goes to the table each time `started` moves. */
type EncounterMapPart = ComponentType<{
  campaignId: string
  encounterId: string
  started: number
}>

export function CombatEncounterPage({
  projection,
  map,
}: {
  projection: ProjectionAction
  map: EncounterMapPart
}) {
  const { dm, enabled } = useCombatViewer()
  if (!dm && !enabled) return <HiddenCombat />
  return dm ? <DmEncounter projection={projection} map={map} /> : <PlayerEncounter />
}

/** A Player opening one encounter (a live link or a past fight) gets its table view. */
function PlayerEncounter() {
  const { encounterId } = useParams()
  const { campaignId } = useCombatViewer()
  const { query, data, stale, retry, updatedAt } = useCombatState(encounterId ?? null)
  const { t } = useTranslation()
  const connected = useCombatRealtime(campaignId, true)
  if (query.isError && !query.data && query.error.message === 'gone') return <NotFound />
  if (!data?.encounter)
    return <QueryFeedback pending={query.isPending} error={query.isError} retry={retry} />
  return (
    <Stack gap="md">
      {/* RYT-126 J4-15: a past fight opened from the list has a way back. */}
      <Button
        component={Link}
        to=".."
        relative="path"
        variant="subtle"
        leftSection={<ArrowLeft size={16} aria-hidden="true" />}
        className="combat-back"
        w="fit-content"
      >
        {t('combat.back')}
      </Button>
      <TableDisplay
        campaignId={campaignId}
        state={data}
        stale={stale}
        connected={connected}
        retry={retry}
        updatedAt={updatedAt}
      />
    </Stack>
  )
}

type DmView = 'table' | 'console'

/** The DM opens the table view; the console is one switch away. */
function DmEncounter({ projection, map }: { projection: ProjectionAction; map: EncounterMapPart }) {
  const { encounterId } = useParams()
  const { campaignId } = useCombatViewer()
  const { query, data } = useCombatState(encounterId ?? null)
  // The bestiary offers the encounter opened last as the target of its one-tap add.
  useEffect(() => {
    if (encounterId && data?.encounter) rememberEncounter(campaignId, encounterId)
  }, [campaignId, encounterId, data?.encounter])
  if (query.isError && !query.data && query.error.message === 'gone') return <NotFound />
  if (!data?.encounter)
    return (
      <QueryFeedback
        pending={query.isPending}
        error={query.isError}
        retry={() => void query.refetch()}
      />
    )
  return (
    <DmViews
      key={encounterId}
      encounterId={encounterId!}
      status={data.encounter.status}
      projection={projection}
      map={map}
    />
  )
}

/**
 * Both views stay mounted once opened and the hidden one keeps its state (selection, open tab,
 * targets), so switching back and forth loses nothing. Drafts have no table view: Players and the
 * shared screen never see them. The choice is kept in `?view=` for reloads.
 */
function DmViews({
  encounterId,
  status,
  projection: Projection,
  map: EncounterMap,
}: {
  encounterId: string
  status: EncounterStatus
  projection: ProjectionAction
  map: EncounterMapPart
}) {
  const { t } = useTranslation()
  const { campaignId } = useCombatViewer()
  const [params, setParams] = useSearchParams()
  const requested = params.get('view')
  const [chosen, setChosen] = useState<DmView>(() =>
    requested === 'console' || requested === 'table'
      ? requested
      : status === 'draft'
        ? 'console'
        : 'table',
  )
  const view: DmView = status === 'draft' ? 'console' : chosen
  const [started, setStarted] = useState(0)
  const [opened, setOpened] = useState<ReadonlySet<DmView>>(() => new Set([view]))
  if (!opened.has(view)) setOpened(new Set([...opened, view]))
  const connected = useCombatRealtime(campaignId, true)
  const full = useCombatState(encounterId)
  const table = useCombatState(encounterId, true, view === 'table')
  const choose = (next: DmView) => {
    setChosen(next)
    // The view coming into sight refetches at once instead of waiting for the next poll, so a fight
    // that ended (or moved on) behind it never shows its old state (RYT-042 R2-3).
    if (next !== view) void (next === 'console' ? full : table).query.refetch()
    const search = new URLSearchParams(params)
    search.set('view', next)
    setParams(search, { replace: true })
  }
  return (
    <Stack gap="md" className="combat-dm-encounter">
      <div className="combat-viewbar">
        <Button
          component={Link}
          to=".."
          relative="path"
          variant="subtle"
          leftSection={<ArrowLeft size={16} aria-hidden="true" />}
          className="combat-back"
        >
          {t('combat.back')}
        </Button>
        {isLive(status) && <Projection campaignId={campaignId} short={t('combat.view.screen')} />}
        {status !== 'draft' && (
          <SegmentedControl
            value={view}
            onChange={(next) => choose(next as DmView)}
            aria-label={t('combat.view.label')}
            className="combat-view-switch"
            data={[
              {
                value: 'table',
                label: (
                  <span className="combat-view-option">
                    <ListOrdered size={18} aria-hidden="true" />
                    {t('combat.view.table')}
                  </span>
                ),
              },
              {
                value: 'console',
                label: (
                  <span className="combat-view-option">
                    <SlidersHorizontal size={18} aria-hidden="true" />
                    {t('combat.view.console')}
                  </span>
                ),
              },
            ]}
          />
        )}
      </div>
      {status !== 'ended' && (
        <PartBoundary fallback={null}>
          <Suspense fallback={null}>
            <EncounterMap campaignId={campaignId} encounterId={encounterId} started={started} />
          </Suspense>
        </PartBoundary>
      )}
      <div hidden={view !== 'table'}>
        {opened.has('table') &&
          (table.data?.encounter ? (
            <TableDisplay
              campaignId={campaignId}
              state={table.data}
              stale={table.stale}
              connected={connected}
              retry={table.retry}
              updatedAt={table.updatedAt}
            />
          ) : (
            <QueryFeedback
              pending={table.query.isPending}
              error={table.query.isError}
              retry={table.retry}
            />
          ))}
      </div>
      <div hidden={view !== 'console'}>
        {opened.has('console') && full.data?.encounter && (
          <DmConsole
            campaignId={campaignId}
            state={full.data}
            stale={full.stale}
            connected={connected}
            retry={full.retry}
            onStarted={() => setStarted((n) => n + 1)}
          />
        )}
      </div>
    </Stack>
  )
}

/** Old table links (RYT-038) land on the encounter, whose default is the table view. */
export function CombatTablePage() {
  const { dm, enabled } = useCombatViewer()
  if (!dm && !enabled) return <HiddenCombat />
  return <Navigate to=".." relative="path" replace />
}
