import { useRef, useState } from 'react'
import { Button, Text, UnstyledButton } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Plus } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Modal } from '@/shared/ui/overlays'
import { campaignChoicesQuery, connectionsQuery, useConnectionActions } from '../api'
import {
  hostOf,
  offeredToolsets,
  scopedToolsets,
  type Connection,
  type McpCampaign,
} from '../domain/connection'
import { AppSeal } from './app-seal'
import { CampaignList, ToolsetPicker } from './consent-page'
import { useAgo } from './use-ago'
import '@/shared/ui/rows.css'
import './ai-connections.css'

export const connectGuidePath = '/connect-ai'

/**
 * RYT-233 (P3 A): the member's AI connections in the Settings drawer. A row per app with where it
 * works and when it was last used; a row opens its detail to change campaigns and toolsets or to
 * disconnect. "Connect another AI" leads to the guide.
 */
export function AiConnectionsSection({
  onNavigate,
  onDialogChange,
}: {
  onNavigate?: () => void
  /** The Settings drawer lets an open dialog take Escape first. */
  onDialogChange?: (opened: boolean) => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const ago = useAgo()
  const connections = useQuery(connectionsQuery(state.user!.id))
  const [openId, setOpenIdState] = useState<string | null>(null)
  const connectLink = useRef<HTMLAnchorElement>(null)
  const setOpenId = (id: string | null) => {
    setOpenIdState(id)
    onDialogChange?.(id !== null)
  }
  // The dialog keeps the connection it opened with: after Disconnect the list refetches without
  // it, and the dialog must stay to finish (notice, focus) before it closes.
  const [kept, setKept] = useState<Connection | null>(null)
  const open = openId ? (connections.data?.find((c) => c.id === openId) ?? kept) : null

  return (
    <div className="ai-connections">
      {connections.isError ? (
        <Text role="alert" className="ai-consent-help">
          {t('aiConnections.loadError')}{' '}
          <UnstyledButton
            className="quiet-word ai-inline-retry"
            onClick={() => void connections.refetch()}
          >
            {t('common.retry')}
          </UnstyledButton>
        </Text>
      ) : connections.isPending ? (
        <Text className="ai-consent-help">{t('common.loading')}</Text>
      ) : connections.data.length === 0 ? (
        <Text className="ai-consent-help">{t('aiConnections.empty')}</Text>
      ) : (
        <ul className="rows">
          {connections.data.map((connection) => {
            const where =
              connection.campaigns.map((c) => c.name).join(', ') || t('aiConnections.noCampaigns')
            return (
              <li key={connection.id} className="rows-line">
                <UnstyledButton
                  className="rows-press"
                  onClick={() => {
                    setKept(connection)
                    setOpenId(connection.id)
                  }}
                  aria-label={t('aiConnections.open', { app: connection.client_name })}
                >
                  <AppSeal name={connection.client_name} size="md" />
                  <span className="rows-words">
                    <span className="rows-name user-copy">{connection.client_name}</span>
                    <span className="rows-note">
                      {hostOf(connection.redirect_origin)} ·{' '}
                      <span className="user-copy">{where}</span>
                    </span>
                    <span className="rows-note">
                      {connection.last_used_at
                        ? t('aiConnections.usedAgo', { time: ago(connection.last_used_at) })
                        : t('aiConnections.neverUsed')}
                    </span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </UnstyledButton>
              </li>
            )
          })}
        </ul>
      )}
      <Link
        ref={connectLink}
        to={connectGuidePath}
        className="quiet-word ai-connect-link"
        onClick={onNavigate}
      >
        <Plus size={18} aria-hidden="true" />
        {connections.data?.length ? t('aiConnections.connect') : t('aiConnections.connectFirst')}
      </Link>
      {open && (
        <ConnectionModal
          connection={open}
          onClose={() => setOpenId(null)}
          onDisconnected={() => {
            setOpenId(null)
            // The row is gone with the connection: focus the way to connect again.
            focusWhenReady(() => connectLink.current, {
              from: null,
              leaving: '.mantine-Modal-root',
            })
          }}
        />
      )}
    </div>
  )
}

function ConnectionModal({
  connection,
  onClose,
  onDisconnected,
}: {
  connection: Connection
  onClose: () => void
  onDisconnected: () => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const choices = useQuery(campaignChoicesQuery(state.user!.id))
  const { update, revoke } = useConnectionActions()
  const [campaigns, setCampaigns] = useState(() =>
    connection.campaigns.filter((c) => c.enabled).map((c) => c.id),
  )
  const [toolsets, setToolsets] = useState<string[]>(connection.toolsets)
  const [confirming, setConfirmingState] = useState(false)
  const confirmTitle = useRef<HTMLHeadingElement>(null)
  const disconnectButton = useRef<HTMLButtonElement>(null)
  // The control that was pressed leaves with the view it belonged to: focus goes to the other view.
  const setConfirming = (next: boolean) => {
    setConfirmingState(next)
    focusWhenReady(() => (next ? confirmTitle.current : disconnectButton.current), {
      leaving: null,
    })
  }
  const busy = update.isPending || revoke.isPending
  const close = () => {
    if (!busy) onClose()
  }
  const list: McpCampaign[] = choices.data ?? []
  const offered = offeredToolsets(list, campaigns)
  const errorText = (error: unknown, fallback: string) => {
    const code = error instanceof Error ? error.message : ''
    if (code === 'stale') return t('aiConnections.error.stale')
    if (code === 'gone') return t('aiConnections.error.gone')
    if (code === 'campaign') return t('aiConnections.error.campaign')
    return fallback
  }

  return (
    <Modal
      opened
      onClose={close}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      closeOnEscape={!busy}
      closeOnClickOutside={!busy}
      title={
        <span className="ai-modal-title">
          <AppSeal name={connection.client_name} size="md" />
          <span>
            <span className="ai-connection-name user-copy">{connection.client_name}</span>
            <span className="ai-connection-meta">{hostOf(connection.redirect_origin)}</span>
          </span>
        </span>
      }
    >
      {confirming ? (
        <div className="ai-modal-body">
          <h2 ref={confirmTitle} tabIndex={-1} className="ai-consent-subtitle">
            {t('aiConnections.disconnectTitle', { app: connection.client_name })}
          </h2>
          <Text>{t('aiConnections.disconnectBody')}</Text>
          {revoke.isError && (
            <Text role="alert" className="ai-consent-error">
              {errorText(revoke.error, t('aiConnections.error.revoke'))}
            </Text>
          )}
          <div className="ai-consent-actions">
            <Button variant="default" onClick={() => setConfirming(false)} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button
              color="red"
              variant="light"
              loading={revoke.isPending}
              onClick={() =>
                revoke.mutate(connection.id, {
                  onSuccess: () => {
                    notifications.show({
                      message: t('aiConnections.disconnected', { app: connection.client_name }),
                    })
                    onDisconnected()
                  },
                })
              }
            >
              {t('aiConnections.disconnect')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="ai-modal-body">
          {choices.isPending ? (
            <Text className="ai-consent-help">{t('common.loading')}</Text>
          ) : choices.isError ? (
            <Text role="alert" className="ai-consent-help">
              {t('aiConnections.loadError')}{' '}
              <UnstyledButton
                className="quiet-word ai-inline-retry"
                onClick={() => void choices.refetch()}
              >
                {t('common.retry')}
              </UnstyledButton>
            </Text>
          ) : (
            <>
              <section className="ai-consent-section" aria-labelledby="ai-modal-campaigns">
                <h2 id="ai-modal-campaigns" className="ai-consent-subtitle">
                  {t('aiConsent.campaigns')}
                </h2>
                {list.some((c) => c.enabled) ? (
                  <CampaignList campaigns={list} chosen={campaigns} onChange={setCampaigns} />
                ) : (
                  <Text className="ai-consent-help">{t('aiConnections.noEligible')}</Text>
                )}
              </section>
              {offered.includes('bestiary') && (
                <section className="ai-consent-section" aria-labelledby="ai-modal-sets">
                  <h2 id="ai-modal-sets" className="ai-consent-subtitle">
                    {t('aiConsent.dmSets')}
                  </h2>
                  <div className="ai-consent-sets">
                    <ToolsetPicker chosen={toolsets} onChange={setToolsets} />
                  </div>
                </section>
              )}
            </>
          )}
          {update.isError && (
            <Text role="alert" className="ai-consent-error">
              {errorText(update.error, t('aiConnections.error.generic'))}
            </Text>
          )}
          <div className="ai-modal-actions">
            <Button
              ref={disconnectButton}
              variant="subtle"
              color="red"
              onClick={() => setConfirming(true)}
              disabled={busy}
            >
              {t('aiConnections.disconnect')}
            </Button>
            <Button
              loading={update.isPending}
              disabled={!choices.isSuccess || campaigns.length === 0}
              onClick={() =>
                update.mutate(
                  {
                    id: connection.id,
                    campaigns,
                    toolsets: scopedToolsets(list, campaigns, toolsets),
                  },
                  {
                    onSuccess: () => {
                      notifications.show({ message: t('aiConnections.saved') })
                      onClose()
                    },
                  },
                )
              }
            >
              {t('aiConnections.save')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
