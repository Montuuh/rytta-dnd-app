import { useRef, useState, type ReactNode } from 'react'
import { Button, Flex, Stack, Text, VisuallyHidden } from '@mantine/core'
import { ChevronLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useNavigate } from 'react-router'
import { QueryFeedback, useCampaign } from '@/features/campaigns'
import { newRequestId } from '@/shared/lib/request-id'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { Modal } from '@/shared/ui/overlays'
import { PageHead } from '@/shared/ui/page-head'
import { UnsavedDialog } from '@/shared/ui/unsaved-dialog'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'
import { useWaysOut } from '@/shared/ui/use-ways-out'
import { deviceZone, useNextSession, useRemoveNextSession, useSetNextSession } from '../api'
import type { DateDraft, NextSession, NextSessionReason } from '../domain/next-session'
import { dayIn, whenText } from '../domain/when'
import {
  erasesAnswers,
  isStale,
  sameDraft,
  seenOf,
  standing,
  startDraft,
  type DayDraft,
} from './date-draft'
import { DateForm } from './date-form'
import './date-form.css'

/** RYT-263 (F1, F2): where the DM sets the date, moves it or takes it away. */
export function NextSessionPage(): ReactNode {
  const campaign = useCampaign()
  // A Player, and the DM's Player view, have the date in Grupo.
  if (campaign.role !== 'dm') return <Navigate to={`/campaign/${campaign.id}/party`} replace />
  return <DatePage key={campaign.id} campaignId={campaign.id} />
}

function DatePage({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation()
  const session = useNextSession(campaignId)
  const heading = useRef<HTMLHeadingElement>(null)
  return (
    <div className="date-page">
      <Link to={`/campaign/${campaignId}`} className="quiet-word date-page-back">
        <ChevronLeft size={18} aria-hidden="true" />
        {t('dm.backHome')}
      </Link>
      <PageHead title={t('next.title')} headingRef={heading} note={false} />
      {session.data ? (
        <DateEditor
          campaignId={campaignId}
          state={session.data}
          now={session.now}
          read={async () => (await session.refetch()).data}
          onFresh={() => heading.current?.focus()}
        />
      ) : (
        <QueryFeedback
          // Asked again by itself every half minute: what failed stays said until it is read.
          pending={!session.isError && session.errorUpdateCount === 0}
          error
          cause={session.error}
          retry={() => void session.refetch()}
          shape={<Skeleton className="date-page-waiting" />}
        />
      )}
    </div>
  )
}

/** One request id for each thing asked: a retry repeats it, a change asks for another. */
function useRequestIds() {
  const last = useRef({ asked: '', id: '' })
  return (asked: string) => {
    if (last.current.asked !== asked) last.current = { asked, id: newRequestId() }
    return last.current.id
  }
}

function DateEditor({
  campaignId,
  state,
  now,
  read,
  onFresh,
}: {
  campaignId: string
  state: NextSession
  now: number
  read: () => Promise<NextSession | undefined>
  onFresh: () => void
}) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const set = useSetNextSession(campaignId)
  const remove = useRemoveNextSession(campaignId)
  const requestId = useRequestIds()
  const begin = (from: NextSession) => {
    const date = standing(from, now)
    return { date, draft: startDraft(from, date, deviceZone()) }
  }
  /** What the form began from: the date on screen then, which the save says it saw. */
  const [start, setStart] = useState(() => begin(state))
  const [draft, setDraft] = useState<DayDraft>(start.draft)
  const [done, setDone] = useState(false)
  const [asking, setAsking] = useState(false)
  const [said, setSaid] = useState('')
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  const begins = (from: NextSession) => {
    const next = begin(from)
    setStart(next)
    setDraft(next.draft)
  }

  const busy = [set, remove].some((write) => write.isPending || write.isSuccess) || done
  const dirty = !sameDraft(draft, start.draft)
  const moved = !busy && isStale(seenOf(start.date), state, now, draft)
  const ended = start.date !== null && standing(state, now) === null
  // Nobody has written anything here: the form shows what there is now.
  if ((moved || ended) && !busy && !dirty && !asking && !set.isError && !remove.isError)
    begins(state)

  const ways = useWaysOut(dirty && !done, (_way, go) => setLeaving(() => go))
  const home = async (said: string) => {
    setDone(true)
    setAsking(false)
    // The question's own history entry goes back before the page moves.
    await afterOverlayEntriesSettle()
    await afterOverlayEntriesSettle()
    await ways.leave(() => {
      void navigate(`/campaign/${campaignId}`, { state: { nextSession: said } })
      // Until "Ahora" is drawn the page's own focus stands in for it.
      // The question gives focus back to its button here, sometimes after this page began to leave.
      focusWhenReady(
        () => document.getElementById('dm-home-now') ?? document.getElementById('main-content'),
        { leaving: '.date-form, [role="dialog"]' },
      )
    })
  }
  const save = async (date: DateDraft) => {
    const seen = seenOf(start.date)
    try {
      const saved = await set.mutateAsync({
        draft: date,
        seen,
        requestId: requestId(JSON.stringify([date, seen])),
      })
      // The hour as it was kept: one that does not exist that night comes back moved.
      await home(t('next.saved', { when: whenText(saved.next ?? date, i18n) }))
    } catch {
      // `set.error` says it beside the button.
    }
  }
  const takeAway = async () => {
    const seen = seenOf(start.date)
    if (!seen || busy) return
    try {
      await remove.mutateAsync({ seen, requestId: requestId(JSON.stringify(['remove', seen])) })
      await home(t('next.noDateLine'))
    } catch (error) {
      if ((error as { reason?: NextSessionReason }).reason === 'stale') setAsking(false)
    }
  }
  const see = async () => {
    const fresh = await read()
    if (!fresh) return
    set.reset()
    remove.reset()
    begins(fresh)
    const date = standing(fresh, now)
    setSaid(date ? t('next.saved', { when: whenText(date, i18n) }) : t('next.noDateLine'))
    onFresh()
  }

  const reason = set.error?.reason
  const stale =
    !busy && (moved || [reason, remove.error?.reason].some((refused) => refused === 'stale'))
  return (
    <>
      <VisuallyHidden role="status">{said}</VisuallyHidden>
      <DateForm
        value={draft}
        onChange={(value) => {
          setDraft(value)
          if (set.isError) set.reset()
        }}
        today={dayIn(now, draft.zone)}
        current={start.date}
        changed={dirty}
        erases={erasesAnswers(state, start.date, draft.day)}
        busy={busy}
        outdated={stale}
        trouble={
          stale ? (
            <div role="alert" className="date-form-trouble">
              <span>{t('next.error.stale')}</span>
              <Button onClick={() => void see()}>{t('next.error.see')}</Button>
            </div>
          ) : (
            reason && (
              <p role="alert" className="date-form-trouble">
                {t(troubles[reason] ?? 'next.error.date')}
              </p>
            )
          )
        }
        quiet={
          start.date && (
            <Button
              variant="subtle"
              color="red"
              aria-disabled={busy || undefined}
              onClick={() => {
                if (!busy) setAsking(true)
              }}
            >
              {t('next.remove')}
            </Button>
          )
        }
        onSubmit={(date) => void save(date)}
      />
      <Modal
        opened={asking}
        onClose={() => {
          if (remove.isPending) return
          setAsking(false)
          remove.reset()
        }}
        title={t('next.remove')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        centered
      >
        <Stack gap="md">
          <Text>{t('next.removeAsk')}</Text>
          {remove.error && remove.error.reason !== 'stale' && (
            <p role="alert" className="date-form-trouble">
              {t(troubles[remove.error.reason] ?? 'next.error.date')}
            </p>
          )}
          <Flex direction={{ base: 'column-reverse', xs: 'row' }} justify="flex-end" gap="sm">
            <Button
              variant="default"
              mih={44}
              data-autofocus
              onClick={() => {
                if (!remove.isPending) setAsking(false)
              }}
            >
              {t('action.cancel')}
            </Button>
            <Button
              variant="light"
              color="red"
              mih={44}
              aria-disabled={remove.isPending || undefined}
              onClick={() => void takeAway()}
            >
              {t('next.remove')}
            </Button>
          </Flex>
        </Stack>
      </Modal>
      <UnsavedDialog
        opened={leaving !== null}
        onStay={() => {
          setLeaving(null)
          ways.stay()
        }}
        onGo={() => {
          const go = leaving
          setLeaving(null)
          if (go) void ways.leave(go, true)
        }}
      />
    </>
  )
}

const troubles: Partial<Record<NextSessionReason, 'next.error.offline' | 'next.error.past'>> = {
  offline: 'next.error.offline',
  date: 'next.error.past',
}
