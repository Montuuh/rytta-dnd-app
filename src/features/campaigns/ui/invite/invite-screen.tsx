import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Alert, Button, Modal } from '@mantine/core'
import { useNetwork } from '@mantine/hooks'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, Copy, Mail, MonitorUp, Share2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { QrCode } from '@/shared/ui/qr-code'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'
import { usePhone } from '@/shared/ui/use-viewport'
import { useCampaign } from '../../campaign-context'
import { joinCodeQuery, useJoinAction } from '../../join-api'
import { formatJoinCode } from '../../domain/join-code'
import { expiryDate, tableDisplayPath } from '../../domain/invite-display'
import { joinLink } from '../../domain/join-link'
import { JoinError } from '../../domain/join-status'
import { EmailInvite, type InviteResult } from './email-invite'
import '@/shared/ui/rows.css'
import './invite.css'

type Status =
  | { kind: 'link-copied' | 'code-copied' | 'shared' | 'renew-failed' | 'renew-offline' }
  | { kind: 'copy-failed'; link: string }
  | { kind: 'renewed'; code: string }

/**
 * RYT-245 (I1 A): "Invitar a la mesa". The QR of the table link on a light plate, the code in two
 * groups, "Compartir enlace" (the device's share sheet, or a copy), "Copiar código", the table
 * display, email invitations and the expiry with "Renovar". Full screen on a phone, a dialog on a
 * tablet. The server refuses the code to anyone but an active DM of the table.
 */
export function InviteScreen({
  opened,
  onClose,
  recipient,
}: {
  opened: boolean
  onClose: () => void
  /** Opens on the text to send to one invited address ("Compartir de nuevo"). */
  recipient?: string | null
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const [view, setView] = useState<'main' | 'email'>(recipient ? 'email' : 'main')
  const [seen, setSeen] = useState({ opened, recipient })
  // Each opening starts where its caller asked.
  if (seen.opened !== opened || seen.recipient !== recipient) {
    setSeen({ opened, recipient })
    if (opened) setView(recipient ? 'email' : 'main')
  }
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t(view === 'email' ? 'invite.email.title' : 'invite.title')}
      fullScreen={phone}
      centered
      size="30rem"
      returnFocus={false}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      {opened && (
        <InviteBody view={view} setView={setView} recipient={recipient ?? null} onClose={onClose} />
      )}
    </Modal>
  )
}

function InviteBody({
  view,
  setView,
  recipient,
  onClose,
}: {
  view: 'main' | 'email'
  setView: (view: 'main' | 'email') => void
  recipient: string | null
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const campaign = useCampaign()
  const navigate = useNavigate()
  const network = useNetwork()
  const phone = usePhone()
  const code = useQuery(joinCodeQuery(state.user!.id, campaign.id))
  const action = useJoinAction()
  const [status, setStatus] = useState<Status | null>(null)
  const [asking, setAsking] = useState(false)
  const renewButton = useRef<HTMLButtonElement>(null)
  const emailRow = useRef<HTMLButtonElement>(null)
  const codeText = useRef<HTMLParagraphElement>(null)
  const forbidden = code.error instanceof JoinError && code.error.reason === 'forbidden'
  const link = code.data ? joinLink(code.data.code) : null
  const initial: InviteResult[] | undefined = recipient
    ? [{ email: recipient, outcome: 'invited' }]
    : undefined

  // A status belongs to the moment it was said; it leaves after a while.
  useEffect(() => {
    if (!status || status.kind === 'copy-failed') return
    const timer = window.setTimeout(() => setStatus(null), 6000)
    return () => window.clearTimeout(timer)
  }, [status])

  if (view === 'email')
    return (
      <div className="invite-screen">
        {!recipient && (
          <Button
            variant="subtle"
            className="invite-back"
            leftSection={<ArrowLeft size={18} aria-hidden="true" />}
            onClick={() => {
              setView('main')
              focusWhenReady(() => emailRow.current)
            }}
          >
            {t('invite.back')}
          </Button>
        )}
        <EmailInvite
          campaignId={campaign.id}
          campaignName={campaign.name}
          link={link}
          initial={initial}
          onDone={onClose}
        />
      </div>
    )

  const copy = async (text: string, kind: 'link-copied' | 'code-copied') => {
    try {
      await navigator.clipboard.writeText(text)
      setStatus({ kind })
    } catch {
      setStatus({ kind: 'copy-failed', link: link ?? text })
    }
  }
  const share = async () => {
    if (!link) return
    const data = { title: t('invite.shareTitle', { campaign: campaign.name }), url: link }
    if (typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare(data)))
      try {
        await navigator.share(data)
        setStatus({ kind: 'shared' })
        return
      } catch (error) {
        // The person closed the share sheet: nothing to say.
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    await copy(link, 'link-copied')
  }
  const renew = () => {
    if (!code.data) return
    action.mutate(
      { kind: 'renew', campaignId: campaign.id, generation: code.data.generation },
      {
        onSuccess: (done) => {
          setAsking(false)
          if (done.kind === 'renew') setStatus({ kind: 'renewed', code: done.result.code })
          focusWhenReady(() => codeText.current)
        },
        onError: (error) =>
          setStatus({
            kind:
              error instanceof JoinError && error.reason === 'offline'
                ? 'renew-offline'
                : 'renew-failed',
          }),
      },
    )
  }
  const openTable = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    onClose()
    void afterOverlayEntriesSettle().then(() => navigate(tableDisplayPath(campaign.id)))
  }

  const statusText = (() => {
    if (!status) return ''
    switch (status.kind) {
      case 'link-copied':
        return t('invite.linkCopied')
      case 'code-copied':
        return t('invite.codeCopied')
      case 'shared':
        return t('invite.shared')
      case 'copy-failed':
        return t('invite.copyFailed', { link: status.link })
      case 'renewed':
        return t('invite.renewed', { code: formatJoinCode(status.code) })
      case 'renew-failed':
        return t('invite.renewFailed')
      case 'renew-offline':
        return t('invite.offline')
    }
  })()

  if (forbidden)
    return (
      <Alert color="red" role="alert">
        {t('invite.forbidden')}
      </Alert>
    )

  const emailRowItem = (
    <div className="rows-line">
      <button
        ref={emailRow}
        type="button"
        className="rows-press"
        onClick={() => {
          setView('email')
        }}
      >
        <span className="rows-face" aria-hidden="true">
          <Mail size={22} />
        </span>
        <span className="rows-words rows-name">{t('invite.byEmail')}</span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </div>
  )

  const qrSize = phone ? 196 : 216
  return (
    <div className="invite-screen">
      <p className="invite-muted invite-subtitle user-copy">
        {t('invite.subtitle', { campaign: campaign.name })}
      </p>
      {code.data && link ? (
        <>
          <span className="invite-qr-plate">
            <QrCode
              value={link}
              size={qrSize}
              label={t('invite.qr', { campaign: campaign.name })}
            />
          </span>
          <div className="invite-code-block">
            <p className="invite-muted">{t('invite.codeCaption')}</p>
            <p ref={codeText} className="invite-code" tabIndex={-1}>
              {formatJoinCode(code.data.code)}
            </p>
          </div>
          <div className="invite-screen-actions">
            <Button
              size="md"
              leftSection={<Share2 size={18} aria-hidden="true" />}
              onClick={() => void share()}
            >
              {t('invite.share')}
            </Button>
            <Button
              size="md"
              variant="default"
              leftSection={<Copy size={18} aria-hidden="true" />}
              onClick={() => void copy(code.data!.code, 'code-copied')}
            >
              {t('invite.copyCode')}
            </Button>
          </div>
          <p className="invite-status" role="status">
            {statusText}
          </p>
          <div className="rows invite-rows">
            <div className="rows-line">
              <Link to={tableDisplayPath(campaign.id)} className="rows-press" onClick={openTable}>
                <span className="rows-face" aria-hidden="true">
                  <MonitorUp size={22} />
                </span>
                <span className="rows-words rows-name">{t('invite.showTable')}</span>
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            </div>
            {emailRowItem}
          </div>
          {asking ? (
            <div className="invite-renew" role="group" aria-labelledby="invite-renew-ask">
              <p id="invite-renew-ask">
                {t('invite.renewAsk', { code: formatJoinCode(code.data.code) })}
              </p>
              <div className="invite-renew-actions">
                <Button
                  variant="subtle"
                  data-renew-cancel
                  disabled={action.isPending}
                  onClick={() => {
                    setAsking(false)
                    focusWhenReady(() => renewButton.current)
                  }}
                >
                  {t('action.cancel')}
                </Button>
                <Button variant="light" loading={action.isPending} onClick={renew}>
                  {t('invite.renewConfirm')}
                </Button>
              </div>
            </div>
          ) : (
            <p className="invite-expiry">
              <span>
                {t('invite.expires', { date: expiryDate(code.data.expires_at, i18n.language) })}
              </span>
              <span aria-hidden="true">·</span>
              <Button
                ref={renewButton}
                variant="subtle"
                size="compact-md"
                h={44}
                onClick={() => {
                  setAsking(true)
                  setStatus(null)
                  focusWhenReady('[data-renew-cancel]')
                }}
              >
                {t('invite.renew')}
              </Button>
            </p>
          )}
        </>
      ) : code.isPending && network.online ? (
        <>
          <Skeleton
            className="invite-qr-skeleton"
            style={{ width: qrSize, height: qrSize }}
            aria-hidden="true"
          />
          <p className="invite-status" role="status">
            {t('invite.loading')}
          </p>
          <div className="rows invite-rows">{emailRowItem}</div>
        </>
      ) : (
        <>
          <Alert color={network.online ? 'red' : 'yellow'} role="alert">
            <p className="invite-alert-text">
              {network.online ? t('invite.error') : t('invite.offline')}
            </p>
            <Button mt="sm" variant="default" onClick={() => void code.refetch()}>
              {t('common.retry')}
            </Button>
          </Alert>
          <div className="rows invite-rows">{emailRowItem}</div>
        </>
      )}
    </div>
  )
}
