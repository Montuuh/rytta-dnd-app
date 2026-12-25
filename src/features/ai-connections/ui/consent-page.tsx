import { useEffect, useId, useState } from 'react'
import { Button, Checkbox, Collapse, Text, UnstyledButton } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Clock, ShieldAlert, ShieldX, Sparkle, UserCheck } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { authorizationQuery, useConsent } from '../api'
import {
  defaultToolsets,
  eligible,
  groupChosen,
  hostOf,
  offeredToolsets,
  scopedToolsets,
  toolsetGroups,
  withGroup,
  type Authorization,
  type McpCampaign,
} from '../domain/connection'
import { AppSeal } from './app-seal'
import '@/shared/ui/page-card.css'
import '@/shared/ui/rows.css'
import './ai-connections.css'

/**
 * RYT-233 (ADR 067, P1 A): the page Supabase Auth sends the member to when an AI app asks to
 * connect. Everything on one page: the app with its real return host, the campaigns it may use,
 * what it can do and the DM's toolsets, a warning, and one "Allow". Rytta reads the request from
 * Auth's own tables; an app that returns anywhere unknown is refused here and in the database.
 */
export function ConsentPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const id = params.get('authorization_id') ?? ''
  const { state } = useAuth()
  const query = useQuery({
    ...authorizationQuery(state.user!.id, id),
    enabled: id.length >= 8,
  })
  const redirect = query.data && 'redirect' in query.data ? query.data.redirect : null
  useEffect(() => {
    if (redirect) window.location.replace(redirect)
  }, [redirect])

  if (id.length < 8)
    return <Notice icon={ShieldX} title={t('aiConsent.pageTitle')} body={t('aiConsent.missing')} />
  if (query.isPending || redirect)
    return (
      <section className="ai-consent" aria-busy="true">
        <Text className="ai-consent-wait">
          {redirect ? t('aiConsent.returning') : t('common.loading')}
        </Text>
      </section>
    )
  if (query.isError) {
    const code = query.error instanceof Error ? query.error.message : ''
    if (code === 'expired' || code === 'gone')
      return (
        <Notice
          icon={Clock}
          title={t('aiConsent.expiredTitle')}
          body={t('aiConsent.expiredBody')}
        />
      )
    return <Notice icon={ShieldX} title={t('aiConsent.pageTitle')} body={t('aiConsent.error')} />
  }
  const authorization = 'authorization' in query.data ? query.data.authorization : null
  if (!authorization) return null
  return <Consent key={id} id={id} authorization={authorization} />
}

function Consent({ id, authorization }: { id: string; authorization: Authorization }) {
  const { t } = useTranslation()
  const consent = useConsent(id)
  const host = authorization.origin_label ?? hostOf(authorization.redirect_origin)
  const app = authorization.client_name.trim() || host || t('aiConsent.refusedUnknown')
  const open = eligible(authorization.campaigns)
  const previous = authorization.current
  const [campaigns, setCampaigns] = useState<string[]>(() =>
    previous
      ? previous.campaigns.filter((c) => open.some((o) => o.id === c.id)).map((c) => c.id)
      : open.length === 1
        ? [open[0]!.id]
        : [],
  )
  const [toolsets, setToolsets] = useState<string[]>(() =>
    previous
      ? previous.toolsets
      : defaultToolsets(
          authorization.campaigns,
          open.map((c) => c.id),
        ),
  )
  const [setsOpen, setSetsOpen] = useState(false)
  const setsId = useId()

  const finish = (allow: boolean) => {
    if (consent.isPending) return
    consent.mutate(
      allow
        ? {
            allow: true,
            campaigns,
            toolsets: scopedToolsets(authorization.campaigns, campaigns, toolsets),
          }
        : { allow: false },
      { onSuccess: (url) => window.location.assign(url) },
    )
  }

  if (authorization.expired)
    return (
      <Notice icon={Clock} title={t('aiConsent.expiredTitle')} body={t('aiConsent.expiredBody')} />
    )
  if (!authorization.allowed)
    return (
      <Notice
        icon={ShieldX}
        title={t('aiConsent.refusedTitle')}
        body={t('aiConsent.refusedBody', {
          host: hostOf(authorization.redirect_origin) || t('aiConsent.refusedUnknown'),
        })}
      />
    )
  if (consent.isSuccess)
    return (
      <section className="ai-consent" aria-busy="true">
        <Text className="ai-consent-wait">{t('aiConsent.returning')}</Text>
      </section>
    )

  const offered = offeredToolsets(authorization.campaigns, campaigns)
  const dmChosen = offered.includes('bestiary')
  const playerChosen = offered.includes('player')
  const chosenGroups = toolsetGroups.filter((group) => groupChosen(group, toolsets)).length

  return (
    <section className="ai-consent" aria-labelledby="ai-consent-title">
      <div className="page-card ai-consent-card">
        <header className="ai-consent-app">
          <AppSeal name={app} />
          <div className="ai-consent-app-text">
            <p className="ai-consent-app-name user-copy">{app}</p>
            <p className="ai-consent-app-host">{host}</p>
          </div>
        </header>
        <p className="ai-consent-first">
          <Sparkle size={16} aria-hidden="true" />
          {authorization.first_time ? t('aiConsent.firstTime') : t('aiConsent.again')}
        </p>
        <h1 id="ai-consent-title" className="ai-consent-title">
          {t('aiConsent.heading', { app })}
        </h1>

        {open.length === 0 ? (
          <section className="ai-consent-section" aria-labelledby="ai-consent-none">
            <h2 id="ai-consent-none" className="ai-consent-subtitle">
              {t('aiConsent.noneTitle')}
            </h2>
            <Text className="ai-consent-help">
              {authorization.campaigns.some((c) => c.role === 'dm')
                ? t('aiConsent.noneBodyDm')
                : t('aiConsent.noneBody')}
            </Text>
            <CampaignList campaigns={authorization.campaigns} chosen={[]} onChange={() => {}} />
          </section>
        ) : (
          <>
            <section className="ai-consent-section" aria-labelledby="ai-consent-campaigns">
              <h2 id="ai-consent-campaigns" className="ai-consent-subtitle">
                {t('aiConsent.campaigns')}
              </h2>
              <Text className="ai-consent-help">{t('aiConsent.campaignsHelp')}</Text>
              <CampaignList
                campaigns={authorization.campaigns}
                chosen={campaigns}
                onChange={setCampaigns}
              />
            </section>

            <section className="ai-consent-section" aria-labelledby="ai-consent-can">
              <h2 id="ai-consent-can" className="ai-consent-subtitle">
                {t('aiConsent.can')}
              </h2>
              <ul className="ai-consent-can">
                <li>{t('aiConsent.canRead')}</li>
                {playerChosen && <li>{t('aiConsent.canPlayer')}</li>}
              </ul>
              {dmChosen && (
                <div className="ai-consent-sets">
                  <UnstyledButton
                    className="rows-press"
                    w="100%"
                    aria-expanded={setsOpen}
                    aria-controls={setsId}
                    onClick={() => setSetsOpen((value) => !value)}
                  >
                    <span className="rows-words rows-name">{t('aiConsent.dmSets')}</span>
                    <span className="rows-note tabular">
                      {t('aiConsent.dmSetsChosen', { count: chosenGroups })}
                    </span>
                    <ChevronDown size={18} aria-hidden="true" className="ai-consent-chevron" />
                  </UnstyledButton>
                  <Collapse expanded={setsOpen} id={setsId}>
                    <ToolsetPicker chosen={toolsets} onChange={setToolsets} />
                  </Collapse>
                </div>
              )}
            </section>
          </>
        )}

        <p className="ai-consent-warning">
          <ShieldAlert size={20} aria-hidden="true" />
          <span>{t('aiConsent.warning')}</span>
        </p>
        {consent.isError && (
          <Text role="alert" className="ai-consent-error">
            {t('aiConsent.saveError')}
          </Text>
        )}
        {open.length > 0 && campaigns.length === 0 && (
          <Text id="ai-consent-need" className="ai-consent-help">
            {t('aiConsent.chooseOne')}
          </Text>
        )}
        <div className="ai-consent-actions">
          <Button variant="default" onClick={() => finish(false)} disabled={consent.isPending}>
            {t('aiConsent.deny')}
          </Button>
          {open.length > 0 && (
            <Button
              onClick={() => finish(true)}
              loading={consent.isPending}
              disabled={campaigns.length === 0}
              aria-describedby={campaigns.length === 0 ? 'ai-consent-need' : undefined}
            >
              {t('aiConsent.allow')}
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}

/** The member's campaigns with a tick each; those whose DM has not switched the AI on stay off. */
export function CampaignList({
  campaigns,
  chosen,
  onChange,
}: {
  campaigns: McpCampaign[]
  chosen: string[]
  onChange: (next: string[]) => void
}) {
  const { t } = useTranslation()
  const role = (campaign: McpCampaign) => {
    if (!campaign.enabled)
      return campaign.role === 'dm' ? t('aiConsent.offForDms') : t('aiConsent.offForPlayers')
    if (campaign.role === 'dm') return t('aiConsent.asDm')
    return campaign.character
      ? t('aiConsent.asPlayerWith', { character: campaign.character })
      : t('aiConsent.asPlayer')
  }
  return (
    <ul className="rows">
      {campaigns.map((campaign) => (
        <li
          key={campaign.id}
          className="rows-line ai-choice-row"
          data-off={!campaign.enabled || undefined}
        >
          <Checkbox
            size="md"
            disabled={!campaign.enabled}
            checked={chosen.includes(campaign.id)}
            onChange={(event) =>
              onChange(
                event.currentTarget.checked
                  ? [...chosen, campaign.id]
                  : chosen.filter((value) => value !== campaign.id),
              )
            }
            label={<span className="user-copy">{campaign.name}</span>}
            description={role(campaign)}
          />
        </li>
      ))}
    </ul>
  )
}

/** The DM's toolsets in two groups: what only prepares content, and what moves the game. */
export function ToolsetPicker({
  chosen,
  onChange,
}: {
  chosen: string[]
  onChange: (next: string[]) => void
}) {
  const { t } = useTranslation()
  const block = (moves: boolean) => (
    <fieldset className="ai-sets-group">
      <legend className="ai-sets-legend">
        {moves ? t('aiConsent.move') : t('aiConsent.prepare')}
      </legend>
      {moves && (
        <p className="ai-sets-approval">
          <UserCheck size={16} aria-hidden="true" />
          {t('aiConsent.approval')}
        </p>
      )}
      <ul className="rows">
        {toolsetGroups
          .filter((group) => group.moves === moves)
          .map((group) => (
            <li key={group.key} className="rows-line ai-choice-row">
              <Checkbox
                size="md"
                checked={groupChosen(group, chosen)}
                onChange={(event) =>
                  onChange(withGroup(chosen, group, event.currentTarget.checked))
                }
                label={t(`aiSets.${group.key}`)}
                description={t(`aiSets.${group.key}Help`)}
              />
            </li>
          ))}
      </ul>
    </fieldset>
  )
  return (
    <div className="ai-sets">
      {block(false)}
      {block(true)}
    </div>
  )
}

function Notice({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof ShieldX
  title: string
  body: string
}) {
  return (
    <section className="ai-consent" aria-labelledby="ai-consent-notice">
      <div className="page-card ai-consent-card ai-consent-notice">
        <Icon size={28} aria-hidden="true" className="ai-consent-notice-icon" />
        <h1 id="ai-consent-notice" className="ai-consent-title">
          {title}
        </h1>
        <Text className="ai-consent-help">{body}</Text>
      </div>
    </section>
  )
}
