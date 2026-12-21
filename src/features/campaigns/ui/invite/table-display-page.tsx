import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Button } from '@mantine/core'
import { useNetwork } from '@mantine/hooks'
import { useQuery } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { config } from '@/shared/lib/config'
import { QrCode } from '@/shared/ui/qr-code'
import { useCampaign } from '../../campaign-context'
import { joinCodeQuery, joinRequestsQuery, useJoinAction, useJoinSignals } from '../../join-api'
import { formatJoinCode } from '../../domain/join-code'
import { joinLink } from '../../domain/join-link'
import { expiryDate, initialOf, joinAddress } from '../../domain/invite-display'
import { JoinError, type CampaignJoinRequest } from '../../domain/join-status'
import './invite.css'

type Said = { text: string; at: number }

/**
 * RYT-245 (I2 A): `/campaign/:id/invite-table`, the invitation for a tablet or TV in the middle of
 * the table. A very large QR, the address and the code in huge type, and "Ya están aquí": who got
 * in during the last hours and who is asking, with Aceptar on each and "Aceptar a todos" (J5: the
 * only place with it). Escape or "Cerrar" goes back to where it was opened.
 */
export function InviteTablePage() {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const location = useLocation()
  const navigate = useNavigate()
  const leave = useCallback(() => {
    if (location.key !== 'default') return void navigate(-1)
    void navigate(`/campaign/${campaign.id}/members`, { replace: true })
  }, [location.key, navigate, campaign.id])
  useEffect(() => {
    const previous = document.title
    document.title = `${t('invite.table.documentTitle')} · ${campaign.name}`
    return () => {
      document.title = previous
    }
  }, [t, campaign.name])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      leave()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [leave])
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.focus({ preventScroll: true })
  }, [])

  return (
    <main className="invite-table" aria-labelledby="invite-table-title">
      <div className="invite-table-head">
        <h1
          id="invite-table-title"
          ref={title}
          tabIndex={-1}
          className="invite-table-title user-copy"
        >
          {t('invite.table.title', { campaign: campaign.name })}
        </h1>
        <Button
          size="lg"
          variant="default"
          leftSection={<X size={20} aria-hidden="true" />}
          onClick={leave}
        >
          {t('invite.table.close')}
        </Button>
      </div>
      {campaign.role === 'dm' && config.VITE_DATA_MODE === 'supabase' ? (
        <TableInvitation campaignId={campaign.id} campaignName={campaign.name} />
      ) : (
        <Alert color="red" role="alert" className="invite-table-state">
          {t('invite.table.forbidden')}
        </Alert>
      )}
    </main>
  )
}

function TableInvitation({
  campaignId,
  campaignName,
}: {
  campaignId: string
  campaignName: string
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const userId = state.user!.id
  const network = useNetwork()
  useJoinSignals({ kind: 'dm', campaignId })
  const code = useQuery(joinCodeQuery(userId, campaignId))
  const people = useQuery(joinRequestsQuery(userId, campaignId, true))
  const action = useJoinAction()
  const [said, setSaid] = useState<Said | null>(null)
  const [full, setFull] = useState<number | null>(null)
  const forbidden = code.error instanceof JoinError && code.error.reason === 'forbidden'

  // Arrivals and entries are said once each, politely; the first list is not announced.
  const known = useRef<Map<string, CampaignJoinRequest['status']> | null>(null)
  useEffect(() => {
    if (!people.data) return
    const before = known.current
    known.current = new Map(people.data.map((row) => [row.id, row.status]))
    if (!before) return
    const news = people.data.flatMap((row) => {
      if (before.get(row.id) === row.status) return []
      if (row.status === 'pending') return [t('invite.request.wants', { name: row.display_name })]
      if (row.status === 'accepted')
        return [t('invite.request.accepted', { name: row.display_name })]
      return []
    })
    if (news.length > 0) setSaid({ text: news.join(' '), at: Date.now() })
  }, [people.data, t])

  const joined = (people.data ?? []).filter((row) => row.status === 'accepted')
  const asking = (people.data ?? []).filter((row) => row.status === 'pending')
  const tableFull = full !== null && full > 0 && asking.length > 0
  // One filled action: "Aceptar a todos" with two or more asking, the single Aceptar otherwise;
  // none while the table is full (the reason is said under the list).
  const many = asking.length > 1
  const accept = (request: CampaignJoinRequest) =>
    action.mutate(
      { kind: 'decide', campaignId, requestId: request.id, accept: true },
      {
        onSuccess: () => setFull(null),
        onError: (error) => {
          if (error instanceof JoinError && error.reason === 'member-limit') setFull(asking.length)
          else setSaid({ text: t('invite.request.failed'), at: Date.now() })
        },
      },
    )
  const acceptAll = () =>
    action.mutate(
      { kind: 'decide-all', campaignId },
      {
        onSuccess: (done) => {
          if (done.kind !== 'decide-all') return
          setFull(done.result.status === 'full' ? done.result.remaining : null)
        },
        onError: () => setSaid({ text: t('invite.request.failed'), at: Date.now() }),
      },
    )

  const link = code.data ? joinLink(code.data.code) : null
  const person = (row: CampaignJoinRequest, end: ReactNode) => (
    <li key={row.id} className="invite-table-person" data-status={row.status}>
      <span className="join-request-face" aria-hidden="true">
        {initialOf(row.display_name)}
      </span>
      <span className="invite-table-name user-copy">{row.display_name}</span>
      {end}
    </li>
  )
  return (
    <>
      <div className="invite-table-body">
        {code.data && link ? (
          <>
            <div className="invite-table-qr">
              <span className="invite-qr-plate">
                <QrCode
                  value={link}
                  size={320}
                  label={t('invite.qr', { campaign: campaignName })}
                />
              </span>
            </div>
            <div className="invite-table-how">
              <p className="invite-table-lead">{t('invite.table.scan')}</p>
              <p className="invite-table-url">{joinAddress()}</p>
              <p className="invite-table-lead">{t('invite.table.type')}</p>
              <p className="invite-table-code">{formatJoinCode(code.data.code)}</p>
            </div>
          </>
        ) : (
          <div className="invite-table-how">
            {forbidden ? (
              <Alert color="red" role="alert">
                {t('invite.table.forbidden')}
              </Alert>
            ) : code.isPending && network.online ? (
              <p className="invite-table-lead" role="status">
                {t('invite.loading')}
              </p>
            ) : (
              <Alert color={network.online ? 'red' : 'yellow'} role="alert">
                <p className="invite-alert-text">
                  {network.online ? t('invite.error') : t('invite.offline')}
                </p>
                <Button mt="sm" variant="default" onClick={() => void code.refetch()}>
                  {t('common.retry')}
                </Button>
              </Alert>
            )}
          </div>
        )}
        {!forbidden && (
          <div className="invite-table-lists">
            {people.isError && (
              <Alert color="red" role="alert">
                <p className="invite-alert-text">{t('invite.request.loadError')}</p>
                <Button mt="sm" variant="default" onClick={() => void people.refetch()}>
                  {t('common.retry')}
                </Button>
              </Alert>
            )}
            {asking.length > 0 && (
              <section className="invite-table-group" aria-labelledby="invite-table-asking">
                <h2 id="invite-table-asking">{t('invite.table.asking')}</h2>
                <ul className="invite-table-list">
                  {asking.map((row) =>
                    person(
                      row,
                      <Button
                        variant={tableFull ? 'default' : many ? 'light' : 'filled'}
                        disabled={action.isPending || tableFull}
                        aria-describedby={tableFull ? 'invite-table-full' : undefined}
                        loading={
                          action.isPending &&
                          action.variables?.kind === 'decide' &&
                          action.variables.requestId === row.id
                        }
                        aria-label={t('invite.request.acceptLabel', { name: row.display_name })}
                        onClick={() => accept(row)}
                      >
                        {t('invite.request.accept')}
                      </Button>,
                    ),
                  )}
                </ul>
                {many && !tableFull && (
                  <Button
                    size="lg"
                    loading={action.isPending && action.variables?.kind === 'decide-all'}
                    disabled={action.isPending}
                    onClick={acceptAll}
                  >
                    {t('invite.table.acceptAll')}
                  </Button>
                )}
                {tableFull && (
                  <p id="invite-table-full" className="join-request-note" data-outcome="full">
                    {t('invite.table.full', { count: full })}
                  </p>
                )}
              </section>
            )}
            <section className="invite-table-group" aria-labelledby="invite-table-here">
              <h2 id="invite-table-here">{t('invite.table.here')}</h2>
              {people.isSuccess && joined.length === 0 && (
                <p className="invite-table-empty">{t('invite.table.nobody')}</p>
              )}
              {joined.length > 0 && (
                <ul className="invite-table-list">
                  {joined.map((row) =>
                    person(
                      row,
                      <span className="invite-table-ok">
                        <Check size={24} aria-hidden="true" />
                        <span className="visually-hidden">{t('invite.table.joined')}</span>
                      </span>,
                    ),
                  )}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
      <p className="visually-hidden" role="status">
        {tableFull ? t('invite.table.full', { count: full }) : (said?.text ?? '')}
      </p>
      {code.data && (
        <p className="invite-table-foot">
          {t('invite.table.foot', { date: expiryDate(code.data.expires_at, i18n.language) })}
        </p>
      )}
    </>
  )
}
