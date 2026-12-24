import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Alert, Button } from '@mantine/core'
import {
  createNotificationsStore,
  hideNotification,
  Notifications,
  showNotification,
  updateNotification,
} from '@mantine/notifications'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useAuth } from '@/features/auth'
import { config } from '@/shared/lib/config'
import { relativeTime } from '@/shared/lib/relative-time'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/shared/ui/kit/item'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { headerEdge, headerRows } from '@/shared/ui/header-edge'
import { joinRequestsQuery, useJoinAction, useJoinSignals } from '../../join-api'
import { initialOf } from '../../domain/invite-display'
import { JoinError, type CampaignJoinRequest } from '../../domain/join-status'
import { useCampaignView } from '../../view-context'
import type { Campaign } from '../../domain/campaign'
import './invite.css'

/** What a decision ended in, for the card and the polite announcement. */
type Outcome = 'accepted' | 'refused' | 'full' | 'gone' | 'offline' | 'failed'

function outcomeOf(error: unknown): Outcome {
  if (!(error instanceof JoinError)) return 'failed'
  if (error.reason === 'member-limit') return 'full'
  if (error.reason === 'request-unavailable') return 'gone'
  if (error.reason === 'offline') return 'offline'
  return 'failed'
}

function outcomeText(t: TFunction, outcome: Outcome, name: string) {
  switch (outcome) {
    case 'accepted':
      return t('invite.request.accepted', { name })
    case 'refused':
      return t('invite.request.refused', { name })
    case 'full':
      return t('invite.request.full', { name })
    case 'gone':
      return t('invite.request.gone')
    case 'offline':
      return t('invite.request.offline')
    case 'failed':
      return t('invite.request.failed')
  }
}

/** Since when someone asks: "hace 3 min". */
function sinceText(t: TFunction, createdAt: string, language: string, now = Date.now()) {
  return relativeTime(Date.parse(createdAt), now, language) ?? t('invite.request.justNow')
}

/**
 * The cards above the member list: name, since when, Aceptar (the card's filled action) and
 * Rechazar. A full table keeps the request and says so; every outcome is announced politely, and
 * focus moves to the next card or to `fallbackFocus` when the last one leaves.
 */
export function JoinRequestCards({
  campaignId,
  requests,
  failed,
  retry,
  fallbackFocus,
}: {
  campaignId: string
  requests: CampaignJoinRequest[]
  failed: boolean
  retry: () => void
  fallbackFocus: () => HTMLElement | null
}) {
  const { t, i18n } = useTranslation()
  const decide = useJoinAction()
  const [announce, setAnnounce] = useState('')
  const [notes, setNotes] = useState<Record<string, Outcome>>({})
  const deciding =
    decide.isPending && decide.variables?.kind === 'decide' ? decide.variables.requestId : null

  const answer = (request: CampaignJoinRequest, accept: boolean) => {
    if (decide.isPending) return
    decide.mutate(
      { kind: 'decide', campaignId, requestId: request.id, accept },
      {
        onSuccess: () => {
          setAnnounce(outcomeText(t, accept ? 'accepted' : 'refused', request.display_name))
          const next = [...document.querySelectorAll<HTMLElement>('[data-join-request]')].find(
            (card) => card.dataset.joinRequest !== request.id,
          )
          focusWhenReady(
            () => next?.querySelector<HTMLElement>('[data-join-accept]') ?? fallbackFocus(),
            { leaving: null },
          )
        },
        onError: (error) => {
          const outcome = outcomeOf(error)
          setNotes((current) => ({ ...current, [request.id]: outcome }))
          setAnnounce(outcomeText(t, outcome, request.display_name))
        },
      },
    )
  }

  return (
    <>
      <p className="visually-hidden" role="status">
        {announce}
      </p>
      {failed && (
        <Alert color="red" role="alert">
          <p className="invite-alert-text">{t('invite.request.loadError')}</p>
          <Button mt="sm" variant="default" onClick={retry}>
            {t('common.retry')}
          </Button>
        </Alert>
      )}
      {requests.length > 0 && (
        <section className="join-requests" aria-labelledby="join-requests-title">
          <h3 id="join-requests-title" className="join-requests-title">
            {t('invite.requests.title')}
          </h3>
          <ItemGroup className="tw:gap-2">
            {requests.map((request, position) => {
              const name = request.display_name
              const note = notes[request.id]
              // A full table keeps the request: Aceptar waits, with the reason under it.
              const full = note === 'full'
              const noteId = `join-request-note-${request.id}`
              return (
                <Item
                  key={request.id}
                  role="listitem"
                  variant="outline"
                  data-join-request={request.id}
                  className="join-request-card tw:flex-wrap tw:gap-3"
                >
                  <ItemMedia aria-hidden="true">
                    <span className="join-request-face">{initialOf(name)}</span>
                  </ItemMedia>
                  <ItemContent className="tw:min-w-0 tw:basis-40">
                    <ItemTitle className="user-copy tw:text-base tw:font-semibold">
                      {t('invite.request.wants', { name })}
                    </ItemTitle>
                    <ItemDescription className="tw:line-clamp-none tw:text-sm">
                      {sinceText(t, request.created_at, i18n.language)}
                    </ItemDescription>
                  </ItemContent>
                  <ItemActions className="join-request-actions">
                    <Button
                      variant="subtle"
                      color="red"
                      disabled={decide.isPending}
                      aria-label={t('invite.request.refuseLabel', { name })}
                      onClick={() => answer(request, false)}
                    >
                      {t('invite.request.refuse')}
                    </Button>
                    <Button
                      className="join-request-accept"
                      // One filled action per view: the first card's; the others are outlined.
                      variant={full ? 'default' : position === 0 ? 'filled' : 'outline'}
                      data-join-accept
                      loading={deciding === request.id && decide.variables?.kind === 'decide'}
                      disabled={decide.isPending || full}
                      aria-describedby={full ? noteId : undefined}
                      aria-label={t('invite.request.acceptLabel', { name })}
                      onClick={() => answer(request, true)}
                    >
                      {t('invite.request.accept')}
                    </Button>
                  </ItemActions>
                  {note && (
                    <p id={noteId} className="join-request-note" data-outcome={note}>
                      {outcomeText(t, note, name)}
                    </p>
                  )}
                </Item>
              )
            })}
          </ItemGroup>
        </section>
      )}
    </>
  )
}

/** RYT-245: this ticket's own notices, in their own container under the header. */
const joinNotices = createNotificationsStore()

/**
 * The bottom of the app header (campaign name, profile and, on a tablet, the tab bar), followed as
 * it grows when its second row arrives, so the notices never cover it.
 */
function useHeaderBottom() {
  const [bottom, setBottom] = useState(16)
  useEffect(() => {
    const header = document.querySelector<HTMLElement>('.app-header')
    if (!header) return
    const place = () => setBottom(Math.round(headerEdge()) + 8)
    const observer = new ResizeObserver(place)
    const follow = () => [header, ...headerRows()].forEach((one) => observer.observe(one))
    follow()
    place()
    const rows = new MutationObserver(follow)
    rows.observe(header, { childList: true })
    window.addEventListener('scroll', place, { passive: true })
    return () => {
      observer.disconnect()
      rows.disconnect()
      window.removeEventListener('scroll', place)
    }
  }, [])
  return bottom
}

/** Pages where the requests are already on screen, or where a notice would show to the table.
 * RYT-255: the DM's landing answers them in "Te esperan", with its five seconds to undo. */
const quietHere = (pathname: string, search: string) => {
  if (/\/(?:invite-table|tabletop-table)$/.test(pathname)) return true
  if (/\/campaign\/[^/]+\/?$/.test(pathname)) return true
  if (!pathname.endsWith('/members')) return false
  const panel = new URLSearchParams(search).get('panel')
  return panel === null || panel === 'members'
}

/**
 * RYT-245 (I6 B): wherever the DM is in the campaign, "<name> quiere unirse" arrives as a notice
 * with Aceptar and Rechazar. Only requests that arrive while the DM is here are told; the ones
 * already waiting are the cards of Members. Realtime first, a slow poll behind it.
 */
export function JoinRequestNotices({ campaign }: { campaign: Campaign }) {
  if (config.VITE_DATA_MODE !== 'supabase' || campaign.role !== 'dm') return null
  return <NoticeHost campaignId={campaign.id} />
}

function NoticeHost({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const { playerPreview } = useCampaignView()
  const { pathname, search } = useLocation()
  const watching = !playerPreview
  useJoinSignals(watching ? { kind: 'dm', campaignId } : null, false)
  const requests = useQuery({
    ...joinRequestsQuery(state.user!.id, campaignId),
    enabled: watching,
  })
  const decideAction = useJoinAction()
  const decide = useRef(decideAction.mutate)
  useEffect(() => {
    decide.current = decideAction.mutate
  })
  const seen = useRef<Set<string> | null>(null)
  // Answered from the notice: it now shows the outcome, which stays when the request leaves.
  const answered = useRef(new Set<string>())
  // Where the DM was before reaching into a notice: focus goes back there when it closes.
  const before = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const remember = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null
      if (target && !target.closest('.join-notices') && target !== document.body)
        before.current = target
    }
    document.addEventListener('focusin', remember)
    return () => document.removeEventListener('focusin', remember)
  }, [])
  const top = useHeaderBottom()
  const quiet = quietHere(pathname, search)

  useEffect(() => {
    if (!requests.data) return
    const waiting = requests.data.filter((row) => row.status === 'pending')
    const known = seen.current
    seen.current = new Set(waiting.map((row) => row.id))
    // Gone from the list (answered elsewhere, withdrawn, lapsed): its notice goes too.
    for (const id of known ?? [])
      if (!seen.current.has(id) && !answered.current.has(id))
        hideNotification(`join-${id}`, joinNotices)
    if (known === null || quiet) return
    for (const request of waiting.filter((row) => !known.has(row.id))) {
      const id = `join-${request.id}`
      const name = request.display_name
      const giveBack = () => {
        const active = document.activeElement
        if (active && active !== document.body && !active.closest('.join-notices')) return
        const target = before.current
        if (target?.isConnected) target.focus()
      }
      const outcome = (text: string, failed: boolean) => {
        updateNotification(
          {
            id,
            title: null,
            color: failed ? 'red' : undefined,
            autoClose: failed ? false : 8000,
            withCloseButton: true,
            closeButtonProps: { 'aria-label': t('common.close'), size: 44 },
            className: 'join-toast',
            onClose: giveBack,
            message: (
              <span id={`${id}-outcome`} className="join-toast-outcome" tabIndex={-1}>
                {text}
              </span>
            ),
          },
          joinNotices,
        )
        // The answer replaced the buttons: focus stays on the notice, on what happened.
        focusWhenReady(`#${id}-outcome`, { leaving: null })
      }
      const answer = (accept: boolean) => {
        answered.current.add(request.id)
        decide.current(
          { kind: 'decide', campaignId, requestId: request.id, accept },
          {
            onSuccess: () => outcome(outcomeText(t, accept ? 'accepted' : 'refused', name), false),
            onError: (error) => outcome(outcomeText(t, outcomeOf(error), name), true),
          },
        )
      }
      showNotification(
        {
          id,
          role: 'status',
          className: 'join-toast',
          autoClose: 20_000,
          withCloseButton: true,
          closeButtonProps: { 'aria-label': t('common.close'), size: 44 },
          onClose: giveBack,
          title: <span className="user-copy">{t('invite.request.wants', { name })}</span>,
          message: (
            <span className="join-toast-actions">
              <Button
                variant="subtle"
                color="red"
                aria-label={t('invite.request.refuseLabel', { name })}
                onClick={() => answer(false)}
              >
                {t('invite.request.refuse')}
              </Button>
              <Button
                aria-label={t('invite.request.acceptLabel', { name })}
                onClick={() => answer(true)}
              >
                {t('invite.request.accept')}
              </Button>
            </span>
          ),
        },
        joinNotices,
      )
    }
  }, [requests.data, quiet, campaignId, t])

  // No height cap: a long name at large text wraps and the answers stack, never cut.
  return (
    <Notifications
      store={joinNotices}
      position="top-center"
      className="join-notices"
      // A variable on every root of this container; only its top-center one reads it.
      style={{ '--join-notices-top': `${top}px` } as CSSProperties}
      notificationMaxHeight={2000}
      zIndex={400}
    />
  )
}
