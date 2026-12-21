import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Alert, Avatar, Button, Loader, Paper, Skeleton, Text, Title } from '@mantine/core'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ban,
  CircleAlert,
  DoorClosed,
  Hourglass,
  SearchX,
  Timer,
  Undo2,
  UserRound,
  Users,
  WifiOff,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { artUrl, pickByKey } from '@/shared/ui/art-url'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { PageHead } from '@/shared/ui/page-head'
import {
  joinPreviewQuery,
  myJoinRequestsQuery,
  useJoinAction,
  useJoinSignals,
} from '../../join-api'
import { formatJoinCode, isJoinCode, normalizeJoinCode } from '../../domain/join-code'
import { joinRoute } from '../../domain/join-link'
import {
  JoinError,
  joinRequestState,
  type JoinReason,
  type JoinRequestResult,
} from '../../domain/join-status'
import { initialsOf, joinPeople, joinScreen, type JoinScreenInput } from '../../domain/join-view'
import { JoinCodeForm } from './join-code-form'
import './join.css'

/** The painted covers of My campaigns; a table seen through its code gets one from its id. */
const covers = [
  'forest',
  'mountains',
  'coast',
  'desert',
  'underdark',
  'frost',
  'swamp',
  'city',
] as const

/**
 * RYT-245: `/unirse` asks for a code; `/unirse/<code>` shows the table behind it (I3 A), sends the
 * request, waits for the DM (I6 B) and opens the campaign once the DM lets the Player in.
 */
export function JoinPage() {
  const { code: raw } = useParams()
  const code = raw ? normalizeJoinCode(raw) : ''
  if (!raw || !isJoinCode(code)) return <JoinEntry malformed={raw} />
  return <JoinTable key={code} code={code} />
}

/** The code typed by hand, from `/unirse` or from a link whose code is cut or mistyped. */
function JoinEntry({ malformed }: { malformed?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <div className="join-page">
      <PageHead title={t('join.title')} />
      <Paper className="join-entry" p={{ base: 'md', sm: 'lg' }}>
        <JoinCodeForm
          initial={malformed ?? ''}
          error={malformed ? t('join.code.malformed') : undefined}
          onCode={(code) => void navigate(joinRoute(code))}
        />
      </Paper>
    </div>
  )
}

const failureKeys = {
  offline: 'join.fail.offline',
  'too-many-requests': 'join.fail.tooManyRequests',
  'too-many-attempts': 'join.tooMany.body',
  'member-limit': 'join.full.body',
} as const
const failureKey = (reason: JoinReason) =>
  reason in failureKeys ? failureKeys[reason as keyof typeof failureKeys] : 'join.fail.unavailable'

function JoinTable({ code }: { code: string }) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const userId = state.user!.id
  const navigate = useNavigate()
  const cache = useQueryClient()
  const titleId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const preview = useQuery(joinPreviewQuery(userId, code))
  const action = useJoinAction()
  const [outcome, setOutcome] = useState<JoinRequestResult | null>(null)
  const table = preview.data
  const requestId =
    outcome?.status === 'pending'
      ? outcome.request_id
      : !outcome && table?.status === 'pending'
        ? table.request_id
        : null
  const requests = useQuery({ ...myJoinRequestsQuery(userId), enabled: requestId !== null })
  useJoinSignals(requestId ? { kind: 'player', userId } : null)
  const row = requestId ? requests.data?.find((request) => request.id === requestId) : undefined
  const previewState: JoinScreenInput['preview'] = preview.isPending
    ? { state: 'pending', paused: preview.fetchStatus === 'paused' }
    : preview.isError
      ? {
          state: 'error',
          reason: preview.error instanceof JoinError ? preview.error.reason : 'unavailable',
        }
      : { state: 'success', status: preview.data.status }
  const screen = joinScreen({
    preview: previewState,
    outcome: outcome?.status ?? null,
    request: row ? joinRequestState(row) : null,
  })
  const campaignId = outcome?.campaign_id ?? row?.campaign_id ?? table?.campaign_id ?? null
  const name = table?.campaign_name ?? row?.campaign_name ?? ''
  const dm = table?.dm_names[0] ?? t('join.theDm')

  // Inside: the list of tables is refreshed first, so the campaign opens without a lookup miss.
  const entering = screen === 'member' || screen === 'accepted'
  useEffect(() => {
    if (!entering || !campaignId) return
    let cancelled = false
    void cache.invalidateQueries({ queryKey: ['private', userId, 'campaigns'] }).finally(() => {
      if (!cancelled) void navigate(`/campaign/${campaignId}`, { replace: true })
    })
    return () => {
      cancelled = true
    }
  }, [entering, campaignId, cache, navigate, userId])

  // A new screen replaces the button that had focus: the heading takes it, and is announced.
  const shown = useRef(screen)
  useEffect(() => {
    if (shown.current === screen) return
    shown.current = screen
    focusWhenReady(() => heading.current, { from: null })
  }, [screen])

  const ask = () =>
    action.mutate(
      { kind: 'request', code },
      { onSuccess: (done) => done.kind === 'request' && setOutcome(done.result) },
    )
  const cancel = () => {
    if (!requestId) return
    action.mutate(
      { kind: 'withdraw', requestId },
      { onSuccess: () => void navigate('/', { replace: true }) },
    )
  }
  const reason = action.error instanceof JoinError ? action.error.reason : 'unavailable'
  const failed = action.isError && (
    <Alert color="red" role="alert" className="join-alert">
      <Text size="sm">
        {action.variables?.kind === 'withdraw' ? t('join.cancelFailed') : t(failureKey(reason))}
      </Text>
    </Alert>
  )
  const toHub = (
    <Button component={Link} to="/" size="md">
      {t('join.toHub')}
    </Button>
  )
  const again = (
    <Button size="md" loading={action.isPending} onClick={ask}>
      {t('join.again')}
    </Button>
  )

  if (screen === 'loading')
    return (
      <div className="join-page" aria-busy="true">
        <Paper className="join-card">
          <Skeleton className="join-cover" radius={0} />
          <div className="join-body">
            <Skeleton height={14} width="40%" />
            <Skeleton height={28} width="75%" />
            <Skeleton height={14} width="60%" />
          </div>
        </Paper>
        <Text role="status" className="visually-hidden">
          {t('common.loading')}
        </Text>
      </div>
    )

  if (screen === 'confirm' || screen === 'invited') {
    const people = joinPeople(
      table?.dm_names ?? [],
      table?.member_names ?? [],
      table?.member_count ?? 0,
    )
    const list = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
      people.more > 0 ? [...people.names, t('join.more', { count: people.more })] : people.names,
    )
    const cover = pickByKey(campaignId ?? code, covers)
    return (
      <div className="join-page">
        <Paper component="article" className="join-card" aria-labelledby={titleId}>
          <div className="join-cover">
            <img
              src={artUrl(`covers/${cover}`)}
              alt=""
              aria-hidden="true"
              decoding="async"
              draggable={false}
            />
          </div>
          <div className="join-body">
            {table?.dm_names[0] && (
              <div className="join-by">
                <Face name={table.dm_names[0]} />
                <Text className="join-muted user-copy">{t('join.invitedBy', { dm })}</Text>
              </div>
            )}
            <Title
              order={1}
              id={titleId}
              ref={heading}
              tabIndex={-1}
              className="join-title user-copy"
            >
              {name}
            </Title>
            {people.names.length > 0 && (
              <div className="join-by">
                <Avatar.Group spacing={8} aria-hidden="true">
                  {people.names.slice(0, 3).map((person, index) => (
                    <Face key={`${person}-${index}`} name={person} />
                  ))}
                </Avatar.Group>
                <Text className="join-muted user-copy">
                  {t('join.people', { names: list, count: people.names.length + people.more })}
                </Text>
              </div>
            )}
            <div className="join-role">
              <span className="join-role-icon" aria-hidden="true">
                <UserRound size={18} />
              </span>
              <div>
                <Text fw={600}>{t('join.asPlayer')}</Text>
                <Text size="sm" className="join-muted">
                  {screen === 'invited' ? t('join.invitedHint') : t('join.approvalHint', { dm })}
                </Text>
              </div>
            </div>
            {failed}
            <div className="join-actions">
              <Button component={Link} to="/" variant="subtle" size="md">
                {t('join.notNow')}
              </Button>
              <Button size="md" className="join-grow" loading={action.isPending} onClick={ask}>
                {t('join.now')}
              </Button>
            </div>
          </div>
        </Paper>
      </div>
    )
  }

  const states: Partial<
    Record<typeof screen, { icon: ReactNode; title: string; body: string; act: ReactNode }>
  > = {
    waiting: {
      icon: <Hourglass size={30} />,
      title: t('join.waiting', { dm }),
      body: t('join.waitingHint', { name }),
      act: (
        <Button
          variant="subtle"
          color="red"
          size="md"
          loading={action.isPending && action.variables?.kind === 'withdraw'}
          onClick={cancel}
        >
          {t('join.cancel')}
        </Button>
      ),
    },
    member: {
      icon: <Loader size={26} />,
      title: t('join.entering', { name }),
      body: '',
      act: null,
    },
    refused: {
      icon: <DoorClosed size={30} />,
      title: t('join.refused.title'),
      body: t('join.refused.body'),
      act: toHub,
    },
    lapsed: {
      icon: <Hourglass size={30} />,
      title: t('join.lapsed.title'),
      body: t('join.lapsed.body'),
      act: again,
    },
    withdrawn: {
      icon: <Undo2 size={30} />,
      title: t('join.withdrawn.title'),
      body: '',
      act: again,
    },
    full: {
      icon: <Users size={30} />,
      title: t('join.full.title'),
      body: t('join.full.body'),
      act: toHub,
    },
    unknown: {
      icon: <SearchX size={30} />,
      title: t('join.unknown.title'),
      body: t('join.unknown.body'),
      act: (
        <Button component={Link} to="/unirse" size="md">
          {t('join.typeAnother')}
        </Button>
      ),
    },
    'too-many-attempts': {
      icon: <Timer size={30} />,
      title: t('join.tooMany.title'),
      body: t('join.tooMany.body'),
      act: toHub,
    },
    forbidden: {
      icon: <Ban size={30} />,
      title: t('join.forbidden.title'),
      body: t('join.forbidden.body'),
      act: toHub,
    },
    offline: {
      icon: <WifiOff size={30} />,
      title: t('join.offline.title'),
      body: t('join.offline.body', { code: formatJoinCode(code) }),
      act: (
        <Button size="md" onClick={() => void preview.refetch()}>
          {t('common.retry')}
        </Button>
      ),
    },
    error: {
      icon: <CircleAlert size={30} />,
      title: t('join.error.title'),
      body: t('join.error.body'),
      act: (
        <Button size="md" onClick={() => void preview.refetch()}>
          {t('common.retry')}
        </Button>
      ),
    },
  }
  const shownState = states[screen === 'accepted' ? 'member' : screen] ?? states.error!
  return (
    <div className="join-page">
      <Paper component="section" className="join-state" aria-labelledby={titleId}>
        <span className="join-state-icon" aria-hidden="true">
          {shownState.icon}
        </span>
        <Title
          order={1}
          id={titleId}
          ref={heading}
          tabIndex={-1}
          className="join-state-title user-copy"
        >
          {shownState.title}
        </Title>
        {shownState.body && <Text className="join-muted user-copy">{shownState.body}</Text>}
        {failed}
        {shownState.act && <div className="join-state-actions">{shownState.act}</div>}
      </Paper>
      <Text role="status" className="visually-hidden">
        {screen === 'waiting' || entering ? shownState.title : ''}
      </Text>
    </div>
  )
}

/** A round face with the person's initials; the name itself is in the text beside it. */
function Face({ name }: { name: string }) {
  return (
    <Avatar radius="xl" size={30} className="join-face" aria-hidden="true">
      {initialsOf(name)}
    </Avatar>
  )
}
