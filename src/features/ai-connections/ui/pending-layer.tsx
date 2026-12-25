import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Button, Text, UnstyledButton } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery } from '@tanstack/react-query'
import { Eye } from 'lucide-react'
import { Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { useCampaign } from '@/features/campaigns'
import { config } from '@/shared/lib/config'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Drawer } from '@/shared/ui/overlays'
import { pendingPictureQuery, pendingQuery, useDecide, usePendingRealtime } from '../api'
import { aiWords, isPendingKind, waitingFirst, type Pending } from '../domain/pending'
import {
  previewLines,
  reasonText,
  type PreviewPicture,
  type PreviewT,
} from '../domain/preview-text'
import { useAgo } from './use-ago'
import { GolemGlyph } from '@/shared/ui/glyphs/drawings/golem'
import './ai-connections.css'

type PendingContextValue = { open: () => void; waiting: Pending[] }
const PendingContext = createContext<PendingContextValue | null>(null)
const toastId = 'ai-pending'

/**
 * RYT-234 (P8 A): route wrapper for campaign pages. Keeps the member's own pending changes current
 * (realtime signal, no content), tells them at once when their AI asks for something new, and hosts
 * the list where they approve or reject (P7 A). Strips (P6 A) open it.
 */
export function AiPendingLayer() {
  if (config.VITE_DATA_MODE !== 'supabase') return <Outlet />
  return <PendingHost />
}

function PendingHost() {
  const { t } = useTranslation()
  const { state } = useAuth()
  usePendingRealtime(true)
  const pending = useQuery(pendingQuery(state.user!.id, null))
  const [opened, setOpened] = useState(false)
  const waiting = pending.data ? waitingFirst(pending.data).waiting : []
  const seen = useRef<Set<string> | null>(null)

  useEffect(() => {
    if (!pending.data) return
    const ids = waitingFirst(pending.data).waiting.map((p) => p.id)
    if (seen.current === null) {
      seen.current = new Set(ids)
      return
    }
    const fresh = ids.filter((id) => !seen.current!.has(id))
    seen.current = new Set(ids)
    if (fresh.length === 0 || opened) return
    notifications.show({
      id: toastId,
      icon: <GolemGlyph size={20} aria-hidden="true" />,
      autoClose: 8000,
      message: (
        <span className="ai-toast">
          <span>{t('aiPending.toast', { count: fresh.length })}</span>
          <UnstyledButton
            className="ai-toast-action"
            onClick={() => {
              notifications.hide(toastId)
              setOpened(true)
            }}
          >
            {t('aiPending.see')}
          </UnstyledButton>
        </span>
      ),
    })
  }, [pending.data, opened, t])

  return (
    <PendingContext.Provider value={{ open: () => setOpened(true), waiting }}>
      <Outlet />
      <Drawer
        opened={opened}
        onClose={() => setOpened(false)}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        position="right"
        size="lg"
        title={t('aiPending.title')}
        classNames={{ body: 'ai-pending-drawer-body', title: 'ai-pending-drawer-title' }}
      >
        <PendingList
          list={pending.data ?? []}
          failed={pending.isError}
          loading={pending.isPending}
          retry={() => void pending.refetch()}
        />
      </Drawer>
    </PendingContext.Provider>
  )
}

/**
 * RYT-234 (P6 A): the line at the top of the campaign's first screen saying how many changes from
 * the member's own AI wait, with a way to open them. Nothing when none waits here.
 */
export function AiPendingStrip({ above = false }: { above?: boolean } = {}) {
  const { t } = useTranslation()
  const context = useContext(PendingContext)
  const campaign = useCampaign()
  const count = context?.waiting.filter((p) => p.campaign_id === campaign.id).length ?? 0
  if (!context || count === 0) return null
  return (
    <section className="ai-strip" data-above={above || undefined} aria-label={t('aiPending.title')}>
      <GolemGlyph size={22} aria-hidden="true" className="ai-strip-icon" />
      <p className="ai-strip-text">{t('aiPending.strip', { count })}</p>
      <Button size="sm" variant="light" onClick={context.open}>
        {t('aiPending.review')}
      </Button>
    </section>
  )
}

function PendingList({
  list,
  failed,
  loading,
  retry,
}: {
  list: Pending[]
  failed: boolean
  loading: boolean
  retry: () => void
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const decide = useDecide()
  const { waiting, decided } = waitingFirst(list)
  const here = waiting.filter((p) => p.campaign_id === campaign.id)
  const elsewhere = waiting.filter((p) => p.campaign_id !== campaign.id)
  const failures = decide.data?.filter((r) => r.error).length ?? 0
  const [announce, setAnnounce] = useState('')
  // After a decision the decided card leaves the waiting list: focus moves to the next change, or to
  // the list's own message when none waits, and the outcome is announced.
  const run = (ids: string[], approve: boolean) => {
    if (decide.isPending) return
    decide.mutate(
      { ids, approve },
      {
        onSettled: (results) => {
          const done = results?.filter((r) => r.result).length ?? 0
          setAnnounce(
            done === 0
              ? ''
              : t(approve ? 'aiPending.approvedCount' : 'aiPending.rejectedCount', { count: done }),
          )
          const next = [
            ...document.querySelectorAll<HTMLElement>('.ai-pending-card[data-status="pending"]'),
          ].find((card) => !ids.includes(card.dataset.id ?? ''))
          focusWhenReady(
            () =>
              next?.querySelector<HTMLElement>('.ai-pending-title') ??
              document.getElementById('ai-pending-top'),
            { leaving: null },
          )
        },
      },
    )
  }

  if (loading) return <Text className="ai-consent-help">{t('common.loading')}</Text>
  if (failed)
    return (
      <Text role="alert" className="ai-consent-help">
        {t('aiPending.loadError')}{' '}
        <UnstyledButton className="ai-inline-retry" onClick={retry}>
          {t('common.retry')}
        </UnstyledButton>
      </Text>
    )
  return (
    <div className="ai-pending">
      <p className="visually-hidden" role="status">
        {announce}
      </p>
      <p
        id="ai-pending-top"
        tabIndex={-1}
        className={waiting.length === 0 ? 'ai-consent-help' : 'visually-hidden'}
      >
        {waiting.length === 0 ? t('aiPending.empty') : t('aiPending.title')}
      </p>
      {(failures > 0 || decide.isError) && (
        <Text role="alert" className="ai-consent-error">
          {t('aiPending.decideError', { count: Math.max(failures, 1) })}
        </Text>
      )}
      {here.length > 0 && (
        <ul className="ai-pending-list">
          {here.map((p) => (
            <PendingCard
              key={p.id}
              pending={p}
              busy={decide.isPending}
              onDecide={run}
              solo={waiting.length === 1}
            />
          ))}
        </ul>
      )}
      {elsewhere.length > 0 && (
        <section className="ai-pending-recent" aria-labelledby="ai-pending-elsewhere">
          <h3 id="ai-pending-elsewhere" className="ai-campaign-subtitle">
            {t('aiPending.elsewhere')}
          </h3>
          <ul className="ai-pending-list">
            {elsewhere.map((p) => (
              <PendingCard
                key={p.id}
                pending={p}
                busy={decide.isPending}
                onDecide={run}
                solo={waiting.length === 1}
                other
              />
            ))}
          </ul>
        </section>
      )}
      {here.length > 1 && (
        <div className="ai-pending-all">
          <Button
            color="red"
            variant="subtle"
            disabled={decide.isPending}
            onClick={() =>
              run(
                here.map((p) => p.id),
                false,
              )
            }
          >
            {t('aiPending.rejectAll')}
          </Button>
          <Button
            loading={decide.isPending}
            onClick={() =>
              run(
                here.map((p) => p.id),
                true,
              )
            }
          >
            {t('aiPending.approveAll', { count: here.length })}
          </Button>
        </div>
      )}
      {decided.length > 0 && (
        <section className="ai-pending-recent" aria-labelledby="ai-pending-recent">
          <h3 id="ai-pending-recent" className="ai-campaign-subtitle">
            {t('aiPending.recent')}
          </h3>
          <ul className="ai-pending-list">
            {decided.map((p) => (
              <PendingCard key={p.id} pending={p} busy={false} onDecide={run} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function PendingCard({
  pending,
  busy,
  onDecide,
  solo = false,
  other = false,
}: {
  pending: Pending
  busy: boolean
  onDecide: (ids: string[], approve: boolean) => void
  /** The only change waiting: its Approve is the view's primary action. */
  solo?: boolean
  other?: boolean
}) {
  const { t, i18n } = useTranslation()
  const ago = useAgo()
  const title = t(`aiPending.kind.${isPendingKind(pending.kind) ? pending.kind : 'other'}`)
  const app = pending.client_name?.trim() || t('aiConsent.refusedUnknown')
  const words = aiWords(pending)
  const lines = pending.preview
    ? previewLines(t as unknown as PreviewT, pending.preview, i18n.language)
    : []
  // The item or creature a picture change is about, as the database names it.
  const subject =
    pending.preview?.fields.find((field) => field.label === 'Item' || field.label === 'Creature')
      ?.value ?? title
  const titleId = `ai-pending-${pending.id}`
  const waiting = pending.status === 'pending'
  return (
    <li
      className="ai-pending-card"
      aria-labelledby={titleId}
      data-status={pending.status}
      data-id={pending.id}
    >
      <div className="ai-pending-head">
        <h3 id={titleId} className="ai-pending-title" tabIndex={-1}>
          {title}
        </h3>
        {pending.preview?.visible_to_players && (waiting || pending.status === 'approved') && (
          <span className="ai-pending-visible">
            <Eye size={16} aria-hidden="true" />
            {t('aiPending.visible')}
          </span>
        )}
      </div>
      {other && pending.campaign_name && (
        <p className="ai-pending-where user-copy">
          {t('aiPending.otherCampaign', { campaign: pending.campaign_name })}
        </p>
      )}
      {pending.preview ? (
        <>
          {pending.preview.incomplete && (
            <p className="ai-pending-note">{t('aiPending.incomplete')}</p>
          )}
          {lines.length > 0 && (
            <dl className="ai-pending-fields">
              {lines.map((line, index) => (
                <div key={index} className="ai-pending-field">
                  <dt className={line.content ? 'user-copy' : undefined}>{line.label}</dt>
                  {line.picture ? (
                    <dd>
                      <PendingPicture
                        titleId={titleId}
                        picture={line.picture}
                        alt={t('aiPending.pictureAlt', { label: line.label, name: subject })}
                      />
                    </dd>
                  ) : (
                    <dd className="user-copy">{line.value}</dd>
                  )}
                </div>
              ))}
            </dl>
          )}
        </>
      ) : (
        waiting && <p className="ai-pending-note">{t('aiPending.noPreview')}</p>
      )}
      {words && (
        <p className="ai-pending-words user-copy">{t('aiPending.aiSays', { app, words })}</p>
      )}
      <p className="ai-pending-meta">
        {t('aiPending.asked', { app, time: ago(pending.created_at) })}
        {waiting && <> · {t('aiPending.expires', { time: ago(pending.expires_at) })}</>}
      </p>
      {waiting ? (
        <div className="ai-pending-actions">
          <Button
            color="red"
            variant="subtle"
            disabled={busy}
            onClick={() => onDecide([pending.id], false)}
            aria-label={t('aiPending.rejectLabel', { change: title })}
          >
            {t('aiPending.reject')}
          </Button>
          <Button
            variant={solo ? 'filled' : 'light'}
            disabled={busy}
            onClick={() => onDecide([pending.id], true)}
            aria-label={t('aiPending.approveLabel', { change: title })}
          >
            {t('aiPending.approve')}
          </Button>
        </div>
      ) : (
        <p className="ai-pending-status">
          {t(`aiPending.status.${pending.status as Exclude<Pending['status'], 'pending'>}`)}
          {pending.status === 'failed' && pending.error && (
            <>
              {' '}
              ·{' '}
              {t('aiPending.failedWhy', {
                reason: reasonText(t as unknown as PreviewT, pending.error),
              })}
            </>
          )}
        </p>
      )}
    </li>
  )
}

/** RYT-242: a picture in a waiting change's preview, signed with the member's own rights. */
function PendingPicture({
  picture,
  alt,
  titleId,
}: {
  picture: PreviewPicture
  alt: string
  /** The card's title: focus returns there when a retry replaces the button with the picture. */
  titleId: string
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const url = useQuery(pendingPictureQuery(state.user!.id, picture.bucket, picture.path))
  const retried = useRef(false)
  if (url.isError)
    return (
      <span role="alert" className="ai-pending-note">
        {t('aiPending.pictureUnavailable')}{' '}
        <UnstyledButton
          className="ai-inline-retry"
          onClick={() => {
            retried.current = true
            void url.refetch()
          }}
        >
          {t('common.retry')}
        </UnstyledButton>
      </span>
    )
  if (!url.data)
    return <span className="ai-pending-picture" data-loading="true" aria-hidden="true" />
  return (
    <img
      className="ai-pending-picture"
      src={url.data}
      alt={alt}
      loading="lazy"
      decoding="async"
      onLoad={() => {
        if (!retried.current) return
        retried.current = false
        document.getElementById(titleId)?.focus()
      }}
    />
  )
}
