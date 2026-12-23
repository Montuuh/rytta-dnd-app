import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import {
  CampaignSettingsBlock,
  DmCenterShell,
  HomeShortcuts,
  JoinError,
  NowCard,
  SoloRehearsal,
  TablePrepCard,
  WaitingRowView,
  dmHomeQuery,
  dmNow,
  dmPlaceHref,
  drawnRows,
  implementedModuleKeys,
  membersQuery,
  partyBelow,
  partyLevelHref,
  showsTablePrep,
  tablePrepLines,
  useArrivals,
  useCampaign,
  useCampaignView,
  useHeldCommits,
  useJoinAction,
  useOpenJoinRequests,
  useSettleFocus,
  waitingCopy,
  waitingRows,
  type DmNowEncounter,
  type DmNowInput,
  type DmPanel,
  type FirstSession,
  type HeldDecision,
  type HeldFailure,
  type SettingRow,
  type SettleHandlers,
  type TablePrepKey,
  type WaitingHrefs,
  type WaitingRest,
  type WaitingRow,
} from '@/features/campaigns'
import { useAuth } from '@/features/auth'
import { PartyGlance, partyOverviewQuery } from '@/features/characters'
import { useLiveTools } from '@/features/chronicles'
import {
  combatStateQuery,
  encountersQuery,
  isLive,
  sessionContinuityQuery,
  turnOrder,
  useCombatRealtime,
  type Combatant,
} from '@/features/combat'
import { useTreasuryAlerts } from '@/features/economy'
import {
  AwayLines,
  awayOf,
  DmDateBlock,
  nextPhase,
  useNextSession,
  type NextSession,
} from '@/features/next-session'
import { useRestAction, useRestPanel } from '@/features/rest'
import type { ShopAction } from '@/features/shops'
import { config } from '@/shared/lib/config'
import { newRequestId } from '@/shared/lib/request-id'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { RefreshControl } from '@/shared/ui/refresh-control'
import { lazyPart } from '@/shared/lib/failed-parts'
import { PartBoundary } from '@/shared/ui/part-boundary'
import './campaign-landing.css'

// RYT-233: the AI connections feature loads on its own, never with the app shell.
const AiAccessValue = lazyPart(() =>
  import('@/features/ai-connections').then((module) => ({ default: module.AiAccessValue })),
)
const AiPendingStrip = lazyPart(() =>
  import('@/features/ai-connections').then((module) => ({ default: module.AiPendingStrip })),
)

/** RYT-029: the campaign index. The DM gets the command centre home; Players land on Party. */
export function CampaignLanding() {
  const campaign = useCampaign()
  const { playerPreview } = useCampaignView()
  const dm = campaign.role === 'dm' && !playerPreview
  if (!dm) return <Navigate to={`/campaign/${campaign.id}/party`} replace />
  return <DmHome />
}

/** The clock "Sesión abierta · 1 h 20" reads: it moves once a minute, never per second. */
function useMinuteClock() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

const shownName = (combatant: Combatant) => combatant.public_name ?? combatant.name

const undated: NextSession = {
  now: '',
  dm: true,
  can_answer: false,
  next: null,
  people: [],
  last: null,
}

/** Tells that the parts beside it, loaded on demand, are here. */
function Arrived({ tell }: { tell: () => void }) {
  useEffect(tell, [tell])
  return null
}

/** What a page that leads back here did: said once, and not again on a reload. */
function useSaidOnArrival(say: (text: string) => void) {
  const { state, pathname } = useLocation()
  const navigate = useNavigate()
  const said = (state as { nextSession?: unknown } | null)?.nextSession
  const latest = useRef({ say, navigate })
  useEffect(() => {
    latest.current = { say, navigate }
  })
  useEffect(() => {
    if (typeof said !== 'string') return
    // The live region has to be there before its words.
    const timer = window.setTimeout(() => {
      latest.current.say(said)
      void latest.current.navigate(pathname, { replace: true, state: null })
    }, 150)
    return () => window.clearTimeout(timer)
  }, [said, pathname])
}

/** Whose turn it is and the next two who act, as the table screen names them (R4). */
function turnOf(combatants: readonly Combatant[] | undefined) {
  if (!combatants) return { turn: null, after: [] }
  const order = turnOrder(combatants)
  const at = order.findIndex((combatant) => combatant.is_active)
  if (at < 0) return { turn: null, after: [] }
  const active = order[at]!
  const after = [...order.slice(at + 1), ...order.slice(0, at)]
    .filter((combatant) => !combatant.defeated && !combatant.hidden)
    .slice(0, 2)
    .map((combatant) => ({ name: shownName(combatant), hidden: false }))
  return { turn: { name: shownName(active), hidden: active.hidden === true }, after }
}

function failureOf(error: unknown): HeldFailure {
  if (!navigator.onLine) return 'offline'
  if (error instanceof JoinError)
    return error.reason === 'request-unavailable'
      ? 'gone'
      : error.reason === 'offline'
        ? 'offline'
        : 'unavailable'
  // A rest or an order another DM settled first.
  const message = error instanceof Error ? error.message : ''
  return message === 'closed' || message === 'invalid_state' ? 'gone' : 'unavailable'
}

/**
 * RYT-255: the DM's first screen. Left (or first on a phone): "Ahora", the party and "Te
 * esperan"; right: "Prepara tu mesa", the shortcuts and the campaign settings. What "Ahora" shows,
 * the next session's date too (RYT-263), is decided by `dmNow` alone.
 */
function DmHome() {
  const { t, i18n } = useTranslation()
  const campaign = useCampaign()
  const { state } = useAuth()
  const userId = state.user!.id
  const cache = useQueryClient()
  const now = useMinuteClock()

  const encounters = useQuery(encountersQuery(userId, campaign.id))
  const liveEncounters = (encounters.data ?? []).filter((encounter) => isLive(encounter.status))
  const live = liveEncounters[0] ?? null
  // The key the encounter page reads, so "Continuar" opens on a warm cache.
  const combat = useQuery({
    ...combatStateQuery(userId, campaign.id, live?.id ?? null),
    enabled: live !== null,
  })
  useCombatRealtime(campaign.id, live !== null)
  const continuity = useQuery(sessionContinuityQuery(userId, campaign.id))
  const home = useQuery(dmHomeQuery(userId, campaign.id))
  const joinRequests = useOpenJoinRequests(campaign.id, true)
  const party = useQuery(partyOverviewQuery(userId, campaign.id))
  const next = useNextSession(campaign.id)
  const treasury = useTreasuryAlerts(campaign.id, home.isSuccess)
  const { state: restState, suppressBanner } = useRestPanel()
  const tools = useLiveTools()
  const demo = config.VITE_DATA_MODE !== 'supabase'

  // The rest request is a row or a line here: the banner would say it twice.
  useEffect(() => {
    suppressBanner(true)
    return () => suppressBanner(false)
  }, [suppressBanner])

  const asking = joinRequests.data?.length ?? 0
  const facts = home.data ?? null
  const prepLines = facts
    ? tablePrepLines({
        start: null,
        prep: facts.prep,
        modules: campaign.player_modules ?? ['party'],
        members: [],
        pendingInvitations: facts.invitations_pending,
        joinRequests: asking,
        encounters: facts.prep.encounters,
      })
    : null
  const prep = prepLines && facts && showsTablePrep(null, prepLines, facts.prep) ? prepLines : null

  const openRest = restState?.status === 'open' ? restState : null
  const restRow: WaitingRest | null = openRest
    ? (() => {
        const voters = openRest.participants.filter((person) => person.can_rest !== false)
        return {
          id: openRest.id,
          kind: openRest.kind,
          requester: openRest.requester_name,
          yes: voters.filter((person) => person.vote === 'yes').length,
          voters: voters.length,
          at: openRest.created_at,
        }
      })()
    : null

  const liveData = tools?.live.data
  const openSession = liveData?.session && !liveData.session.closed_at ? liveData.session : null
  const lastNote =
    [...(liveData?.notes ?? [])]
      .filter((note) => note.body.trim() !== '')
      .sort((a, b) => b.noted_at.localeCompare(a.noted_at))[0]?.body ?? null
  const { turn, after } = turnOf(combat.data?.combatants)
  const encounterInput: DmNowEncounter | null =
    live && (live.status === 'initiative' || live.status === 'active')
      ? {
          id: live.id,
          name: live.name,
          status: live.status,
          round: live.round,
          turn: combat.data ? turn : null,
          after: combat.data ? after : [],
        }
      : null
  const [dateParts, setDateParts] = useState(false)
  const [datePartsHere] = useState(() => () => setDateParts(true))
  const phase = next.data ? nextPhase(next.data.next, next.now) : 'none'
  const input: DmNowInput = {
    encounter: encounters.isPending
      ? 'loading'
      : encounters.isError && !encounters.data
        ? 'error'
        : encounterInput,
    otherLive: Math.max(0, liveEncounters.length - 1),
    session: demo
      ? 'off'
      : !tools || tools.live.isPending
        ? 'loading'
        : tools.live.isError && !liveData
          ? 'error'
          : openSession
            ? { openedAt: openSession.opened_at, lastNote }
            : null,
    thread: continuity.isPending
      ? 'loading'
      : continuity.isError && !continuity.data
        ? 'error'
        : {
            nextScene: continuity.data.nextScene,
            pendingReward: continuity.data.pendingReward,
            hasRecap: continuity.data.hasSummary ?? continuity.data.sharedRecap.trim() !== '',
          },
    prepShowing: prep !== null,
    rest: restRow ? { id: restRow.id, kind: restRow.kind, requester: restRow.requester } : null,
    joins: (joinRequests.data ?? []).map((request) => ({
      id: request.id,
      name: request.display_name,
      at: request.created_at,
    })),
    next: demo
      ? 'off'
      : next.data
        ? phase === 'none'
          ? null
          : // Drawn whole at once: the card never grows under the thumb as its parts arrive.
            dateParts
            ? { phase, away: awayOf(next.data) }
            : 'loading'
        : // Read again every half minute: one that failed stays failed until it is read.
          next.isError || next.errorUpdateCount > 0
          ? 'error'
          : 'loading',
  }
  const view = dmNow(input)
  const sessionShown =
    view.main.kind === 'session' || view.lines.some((line) => line.kind === 'session')

  // Held decisions (R2): shown at once, sent when the five seconds pass.
  const join = useJoinAction()
  const rest = useRestAction(campaign.id)
  const requestIds = useRef(new Map<string, string>())
  const send = async (key: string, decision: HeldDecision) => {
    const id = key.slice(key.indexOf(':') + 1)
    if (decision.kind === 'join') {
      await join.mutateAsync({
        kind: 'decide',
        campaignId: campaign.id,
        requestId: id,
        accept: decision.accept,
      })
      await cache.invalidateQueries({ queryKey: dmHomeQuery(userId, campaign.id).queryKey })
      return
    }
    if (decision.kind === 'rest') {
      await rest.mutateAsync({ kind: decision.grant ? 'now' : 'cancel', requestId: id })
      return
    }
    if (!navigator.onLine) throw new Error('unavailable')
    // The same request id for every attempt of one decision: a retry is never a second order.
    const requestId = requestIds.current.get(key) ?? newRequestId()
    requestIds.current.set(key, requestId)
    const action: ShopAction = {
      kind: 'respond',
      orderId: id,
      decision: decision.approve ? 'approve' : 'reject',
      prices: [],
      note: '',
      requestId,
    }
    const { changeShop } = await import('@/features/shops')
    await changeShop(campaign.id, action)
    // Gold, stock and inventories move with an order, as the shop screens refresh them.
    await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaign.id] })
  }
  const [result, setResult] = useState('')
  useSaidOnArrival(setResult)
  const held = useHeldCommits({
    send,
    reason: (error) => {
      const failure = failureOf(error)
      // A request that was no longer pending leaves the list; the live region says so.
      if (failure === 'gone') setResult(t('centre.waiting.gone'))
      return failure
    },
  })
  const handlers: SettleHandlers = {
    held: held.state,
    settle: held.settle,
    undo: held.undo,
    retry: held.retry,
    announce: setResult,
  }

  const href = (panel: DmPanel, action?: string) => dmPlaceHref(campaign.id, panel, action)
  const hrefs: WaitingHrefs = {
    shops: `/campaign/${campaign.id}/shops`,
    items: href('items'),
    invitations: href('members', 'sent'),
    treasury: href('treasury'),
    below: partyLevelHref(campaign.id),
    members: href('members'),
  }
  const rows = waitingRows({
    joins: view.waiting.joins,
    rest: view.waiting.rest ? restRow : null,
    home: facts,
    treasury: treasury.ready ? treasury.count : null,
    belowPartyLevel: partyBelow(party.data) ?? 0,
  })
  const lineRows: WaitingRow[] = view.lines.flatMap((line): WaitingRow[] => {
    if (line.kind === 'rest' && restRow) {
      const { kind, ...restOf } = restRow
      return [
        { key: `rest:${restOf.id}`, kind: 'rest', settle: 'place', restKind: kind, ...restOf },
      ]
    }
    return []
  })
  const drawn = drawnRows(rows, held.state)
  const drawnLines = drawnRows(lineRows, held.state)
  const copyOf = (row: WaitingRow) => waitingCopy(row, t, i18n.language, hrefs, now)

  // What the server still lists: a decision that went through is forgotten once it is gone.
  const presentKeys = [
    ...input.joins.map((request) => `join:${request.id}`),
    ...(restRow ? [`rest:${restRow.id}`] : []),
    ...(facts?.orders ?? []).map((order) => `order:${order.id}`),
  ].join('|')
  const prune = held.prune
  useEffect(() => {
    prune(presentKeys ? presentKeys.split('|') : [])
  }, [presentKeys, prune])

  const focus = useSettleFocus(
    [...drawnLines, ...drawn].map((row) => row.key),
    () =>
      // When the thing acted on leaves, focus goes to a heading or the next row, never to
      // another action: one more Enter must not start a session by accident.
      document.getElementById('dm-home-waiting') ?? document.getElementById('dm-home-now'),
  )
  const arrivalRows = [...drawnLines, ...drawn].map((row) => ({
    key: row.key,
    title: copyOf(row).title,
  }))
  const arrived = useArrivals(
    arrivalRows,
    !home.isPending && !joinRequests.isPending && restState !== undefined,
  )

  const startRequest = useRef<string | null>(null)
  const start = {
    run: () => {
      if (!tools) return
      startRequest.current ??= newRequestId()
      tools.start.mutate(
        { requestId: startRequest.current },
        {
          onSuccess: () => {
            startRequest.current = null
            // The date has begun with it.
            void next.refetch()
            focusWhenReady('#dm-home-now')
          },
        },
      )
    },
    pending: tools?.start.isPending ?? false,
    failed: tools?.start.isError ?? false,
  }
  const offset = liveData ? Date.parse(liveData.now) - (tools?.live.dataUpdatedAt ?? 0) : 0
  const elapsed = (openedAt: string) => {
    const minutes = Math.max(0, Math.floor((now + offset - Date.parse(openedAt)) / 60_000))
    const hours = Math.floor(minutes / 60)
    const short = hours
      ? t('centre.now.elapsedHours', {
          hours,
          minutes: String(minutes % 60).padStart(2, '0'),
        })
      : t('centre.now.elapsedMinutes', { minutes })
    return { short, label: t('centre.now.elapsedLabel', { time: short }) }
  }

  const activeCharacter =
    combat.data?.combatants.find((combatant) => combatant.is_active)?.character_id ?? null
  const showParty =
    view.main.kind !== 'fight' &&
    view.main.kind !== 'loading' &&
    (!party.isSuccess || party.data.some((member) => member.is_assigned))
  const waitingFailed = home.isError || joinRequests.isError

  const [rehearsing, setRehearsing] = useState(false)
  const rehearsalFrom = useRef<HTMLElement | null>(null)

  const combatHref = `/campaign/${campaign.id}/combat`
  const draft = encounters.data?.find((encounter) => encounter.status === 'draft')
  const prepHref: Record<TablePrepKey, string> = {
    modules: href('modules'),
    storeroom: href('items'),
    invite: href('members', 'invite'),
    encounter: combatHref,
    session: draft ? `${combatHref}/${draft.id}` : combatHref,
  }
  // A first session: the party and the encounters ready, and the next preparation step as the
  // card's filled action when it is the page's one.
  const nextPrep = prep?.find((line) => line.state === 'next') ?? null
  const first: FirstSession = {
    fact:
      party.isSuccess && facts
        ? [
            t('centre.now.characters', {
              count: party.data.filter((member) => member.is_assigned).length,
            }),
            t('centre.now.encounters', { count: facts.prep.encounters }),
          ].join(' · ')
        : '',
    prep: nextPrep
      ? { label: t(`centre.now.prep.${nextPrep.key}`), href: prepHref[nextPrep.key] }
      : null,
  }
  const visibleModules = (campaign.player_modules ?? ['party']).filter((key) =>
    implementedModuleKeys.has(key),
  ).length
  const settingRows: SettingRow[] = [
    asking > 0
      ? {
          panel: 'members',
          count: asking,
          description: t('invite.home.asking', { count: asking }),
        }
      : { panel: 'members', value: <MembersValue campaignId={campaign.id} /> },
    { panel: 'treasury' },
    { panel: 'modules', value: t('dm.modulesVisible', { count: visibleModules }) },
    { panel: 'dice', value: t(`diceSettings.mode.${campaign.dice_mode}`) },
    { panel: 'content' },
    {
      panel: 'ai',
      value: (
        <PartBoundary fallback={null}>
          <Suspense fallback={null}>
            <AiAccessValue campaignId={campaign.id} />
          </Suspense>
        </PartBoundary>
      ),
    },
    { panel: 'audit' },
  ]

  const queries = [encounters, home, party, continuity, joinRequests, next]
  const refresh = (
    <RefreshControl
      onRefresh={() => {
        queries.forEach((query) => void query.refetch())
        if (live) void combat.refetch()
        void tools?.live.refetch()
      }}
      fetching={queries.some((query) => query.isFetching)}
      updatedAt={Math.max(...queries.map((query) => query.dataUpdatedAt))}
    />
  )

  const settleRow = (row: WaitingRow, thin: boolean): ReactNode => (
    <WaitingRowView
      key={row.key}
      row={row}
      copy={copyOf(row)}
      entry={held.state[row.key]}
      handlers={handlers}
      thin={thin}
    />
  )

  return (
    <DmCenterShell
      current="home"
      pendingProposals={facts?.proposals_pending ?? 0}
      pendingInvitations={facts?.invitations_pending ?? 0}
      sideNav="wide"
      refresh={refresh}
      // The session on the card has its own "Añadir nota".
      note={!sessionShown}
    >
      <div className="dm-home" onFocus={focus.onFocus}>
        <PartBoundary fallback={null}>
          <Suspense fallback={null}>
            <AiPendingStrip />
          </Suspense>
        </PartBoundary>
        <div className="dm-home-grid">
          <div className="dm-home-main">
            <section aria-labelledby="dm-home-now" className="dm-home-block">
              <h2 id="dm-home-now" className="dm-home-title" tabIndex={-1}>
                {t('centre.now.title')}
              </h2>
              <NowCard
                view={view}
                campaignId={campaign.id}
                scene={continuity.data?.nextScene ?? ''}
                party={
                  <PartyGlance
                    campaignId={campaign.id}
                    variant="compact"
                    activeCharacterId={activeCharacter}
                  />
                }
                elapsed={elapsed}
                start={start}
                onAddNote={() => tools?.openSheet()}
                retry={{
                  fight: () => void encounters.refetch(),
                  session: () => void tools?.live.refetch(),
                  thread: () => void continuity.refetch(),
                  next: () => void next.refetch(),
                }}
                first={first}
                headingId="dm-home-now"
                date={
                  next.data && (
                    <PartBoundary look="line" name={t('next.title')}>
                      <Suspense fallback={null}>
                        <DmDateBlock state={next.data} now={next.now} />
                      </Suspense>
                    </PartBoundary>
                  )
                }
                prepareHref={prepHref.session}
                setDateHref={`/campaign/${campaign.id}/next-session`}
                renderAway={(away) =>
                  next.data && (
                    <PartBoundary look="line" name={t('next.title')}>
                      <Suspense fallback={null}>
                        <AwayLines lines={away} people={next.data.people} />
                      </Suspense>
                    </PartBoundary>
                  )
                }
                renderSettle={(line) => {
                  const row = drawnLines.find(
                    (candidate) => candidate.key === `rest:${line.rest.id}`,
                  )
                  return row ? settleRow(row, true) : null
                }}
              />
            </section>

            {showParty && (
              <section aria-labelledby="dm-home-party" className="dm-home-block">
                <h2 id="dm-home-party" className="dm-home-title">
                  {t('centre.party.title')}
                </h2>
                <PartyGlance campaignId={campaign.id} labelledBy="dm-home-party" />
              </section>
            )}

            {(drawn.length > 0 || waitingFailed) && (
              <section aria-labelledby="dm-home-waiting" className="dm-home-block">
                <h2 id="dm-home-waiting" className="dm-home-title" tabIndex={-1}>
                  {t('centre.waiting.title')}
                </h2>
                {waitingFailed && (
                  <p className="dm-wait-error" role="alert">
                    <span>{t('centre.waiting.error')}</span>
                    <Button
                      variant="subtle"
                      className="dm-wait-retry"
                      onClick={() => {
                        if (home.isError) void home.refetch()
                        if (joinRequests.isError) void joinRequests.refetch()
                      }}
                    >
                      {t('common.retry')}
                    </Button>
                  </p>
                )}
                {drawn.length > 0 && (
                  <ul className="dm-waits">{drawn.map((row) => settleRow(row, false))}</ul>
                )}
              </section>
            )}
          </div>

          <div className="dm-home-side">
            {prep && (
              <TablePrepCard
                lines={prep}
                hrefOf={(key) => prepHref[key]}
                pendingInvitations={facts?.invitations_pending ?? 0}
                // Its next step is the card's filled action; the list never fills a second one.
                quiet
                onHidden={() =>
                  focusWhenReady(() =>
                    document.getElementById('dm-home-prep')
                      ? null
                      : (document.getElementById('dm-home-waiting') ??
                        document.getElementById('dm-home-table')),
                  )
                }
              />
            )}
            <HomeShortcuts
              campaignId={campaign.id}
              lastSession={continuity.data?.lastEncounter?.name ?? null}
              onRehearse={(from) => {
                rehearsalFrom.current = from
                setRehearsing(true)
              }}
            />
            <CampaignSettingsBlock campaignId={campaign.id} rows={settingRows} />
          </div>
        </div>
        {/* The date's parts load beside its read, before the card needs them. */}
        <PartBoundary fallback={<Arrived tell={datePartsHere} />}>
          <Suspense fallback={null}>
            <DmDateBlock state={undated} now={0} />
            <AwayLines lines={[]} people={[]} />
            <Arrived tell={datePartsHere} />
          </Suspense>
        </PartBoundary>
        <p className="visually-hidden" role="status" aria-live="polite">
          {arrived}
        </p>
        <p className="visually-hidden" role="status" aria-live="polite">
          {result}
        </p>
      </div>
      {rehearsing && (
        <SoloRehearsal
          close={() => {
            setRehearsing(false)
            focusWhenReady(() => rehearsalFrom.current)
          }}
        />
      )}
    </DmCenterShell>
  )
}

/** The members count, read only while the settings sheet is open. */
function MembersValue({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const members = useQuery(membersQuery(state.user!.id, campaignId))
  return members.data ? t('members.count', { count: members.data.length }) : null
}
