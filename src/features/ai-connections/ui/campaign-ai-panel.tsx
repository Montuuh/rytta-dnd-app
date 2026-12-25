import { useState } from 'react'
import { Button, Switch, Text, UnstyledButton } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery } from '@tanstack/react-query'
import { Eye, Lock, Users } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { Modal } from '@/shared/ui/overlays'
import { campaignAiSettingsQuery, useCampaignAiActions } from '../api'
import type { CampaignAiSettings } from '../domain/connection'
import { connectGuidePath } from './connections-section'
import { useAgo } from './use-ago'
import { CrownGlyph } from '@/shared/ui/glyphs/drawings/crown'
import './ai-connections.css'

type Member = CampaignAiSettings['connections'][number]

/**
 * RYT-233 (P4 A, P5 A): the DM's "External AI" panel in the command centre's Settings group. Two
 * independent switches, off by default (D4): the AI of the campaign's DMs and that of its Players.
 * Below, every member's AI connected to this campaign, with when it was last used and a way to cut
 * it off here.
 */
export function CampaignAiPanel({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const ago = useAgo()
  const settings = useQuery(campaignAiSettingsQuery(state.user!.id, campaignId))
  const { access, cut } = useCampaignAiActions(campaignId)
  const [cutting, setCutting] = useState<Member | null>(null)

  const name = (member: Member) => {
    const known = member.username?.trim() || t('aiCampaign.unknownMember')
    return member.role === 'dm' ? t('aiCampaign.memberDm', { name: known }) : known
  }
  const toggle = (which: 'dms' | 'players') => {
    if (!settings.data || access.isPending) return
    access.mutate({
      dms: which === 'dms' ? !settings.data.dm_enabled : settings.data.dm_enabled,
      players: which === 'players' ? !settings.data.players_enabled : settings.data.players_enabled,
      revision: settings.data.revision,
    })
  }
  const accessError = access.error instanceof Error ? access.error.message : null

  return (
    <section aria-labelledby="dm-ai-title" className="dm-settings-panel ai-campaign">
      <h2 id="dm-ai-title" className="dm-subheading dm-panel-title">
        {t('dm.panelAi')}
      </h2>
      {settings.isPending ? (
        <Text className="ai-consent-help">{t('common.loading')}</Text>
      ) : settings.isError ? (
        <Text role="alert" className="ai-consent-help">
          {t('aiCampaign.loadError')}{' '}
          <UnstyledButton className="ai-inline-retry" onClick={() => void settings.refetch()}>
            {t('common.retry')}
          </UnstyledButton>
        </Text>
      ) : (
        <>
          <ul className="module-switch-list">
            {(
              [
                [
                  'dms',
                  CrownGlyph,
                  settings.data.dm_enabled,
                  'aiCampaign.dms',
                  'aiCampaign.dmsHelp',
                ],
                [
                  'players',
                  Users,
                  settings.data.players_enabled,
                  'aiCampaign.players',
                  'aiCampaign.playersHelp',
                ],
              ] as const
            ).map(([which, Icon, on, label, help]) => (
              <li key={which} className="module-switch-row" data-active={on || undefined}>
                <Icon size={20} className="feature-icon" aria-hidden="true" />
                <span className="ai-switch-text">
                  <span className="module-switch-name">{t(label)}</span>
                  <span id={`dm-ai-${which}-help`} className="ai-switch-help">
                    {t(help)}
                  </span>
                </span>
                <Switch
                  size="lg"
                  checked={on}
                  aria-disabled={access.isPending || undefined}
                  aria-label={t(label)}
                  aria-describedby={`dm-ai-${which}-help`}
                  onLabel={<Eye size={14} aria-hidden="true" />}
                  offLabel={<Lock size={14} aria-hidden="true" />}
                  onChange={() => toggle(which)}
                />
              </li>
            ))}
          </ul>
          {accessError && (
            <Text role="alert" className="ai-consent-error">
              {accessError === 'stale' ? t('aiCampaign.stale') : t('aiCampaign.error')}
            </Text>
          )}

          <div className="ai-campaign-block">
            <h3 className="ai-campaign-subtitle">{t('aiCampaign.connections')}</h3>
            {settings.data.connections.length === 0 ? (
              <Text className="ai-consent-help">{t('aiCampaign.noConnections')}</Text>
            ) : (
              <ul className="ai-connection-list">
                {settings.data.connections.map((member) => (
                  <li key={member.id} className="ai-member-row">
                    <span className="ai-connection-text">
                      <span className="ai-connection-name user-copy">{name(member)}</span>
                      <span className="ai-connection-meta">
                        {member.last_used_at
                          ? t('aiCampaign.used', {
                              app: member.client_name,
                              time: ago(member.last_used_at),
                            })
                          : t('aiCampaign.unused', { app: member.client_name })}
                      </span>
                    </span>
                    <Button
                      variant="subtle"
                      color="red"
                      onClick={() => setCutting(member)}
                      aria-label={t('aiCampaign.cutLabel', { name: name(member) })}
                    >
                      {t('aiCampaign.cut')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link to={connectGuidePath} className="ai-connect-link">
            {t('aiCampaign.guide')}
          </Link>
        </>
      )}

      <Modal
        opened={cutting !== null}
        onClose={() => {
          if (!cut.isPending) setCutting(null)
        }}
        closeOnEscape={!cut.isPending}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        title={cutting ? t('aiCampaign.cutTitle', { name: name(cutting) }) : ''}
      >
        <div className="ai-modal-body">
          <Text>{t('aiCampaign.cutBody')}</Text>
          {cut.isError && (
            <Text role="alert" className="ai-consent-error">
              {t('aiCampaign.error')}
            </Text>
          )}
          <div className="ai-consent-actions">
            <Button variant="default" onClick={() => setCutting(null)} disabled={cut.isPending}>
              {t('common.cancel')}
            </Button>
            <Button
              color="red"
              variant="light"
              loading={cut.isPending}
              onClick={() => {
                if (!cutting) return
                const who = name(cutting)
                cut.mutate(cutting.id, {
                  onSuccess: () => {
                    notifications.show({ message: t('aiCampaign.cutDone', { name: who }) })
                    setCutting(null)
                  },
                })
              }}
            >
              {t('aiCampaign.cut')}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  )
}

/** RYT-233: the switches' state for the DM home's External AI row. */
export function AiAccessValue({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const settings = useQuery(campaignAiSettingsQuery(state.user!.id, campaignId))
  if (!settings.data) return null
  const { dm_enabled: dms, players_enabled: players } = settings.data
  return t(
    dms && players
      ? 'aiCampaign.value.both'
      : dms
        ? 'aiCampaign.value.dms'
        : players
          ? 'aiCampaign.value.players'
          : 'aiCampaign.value.off',
  )
}
