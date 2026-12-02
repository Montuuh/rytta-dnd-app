import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Autocomplete,
  Button,
  Checkbox,
  Drawer,
  Group,
  Modal,
  NumberInput,
  Stack,
  Text,
  Title,
} from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { usePhone } from '@/shared/ui/use-viewport'
import { adminCampaignsQuery, useAiChanges } from '../api'
import {
  aiAssistants,
  spendByMember,
  spendLevel,
  type AiAssistantName,
  type AiCampaign,
  type AiLogEntry,
  type AiMonth,
} from '../domain/ai'
import { assistantName, useUsd } from './ai-format'
import { LogRow } from './ai-log'

/** P4 A, P14 A: the campaigns with AI, a check per assistant, a search to add one and a detail sheet. */
export function AiCampaigns({
  month,
  live,
  log,
}: {
  month: AiMonth
  live: AiMonth
  log: AiLogEntry[]
}) {
  const { t } = useTranslation()
  const usd = useUsd()
  const [open, setOpen] = useState<string | null>(null)
  const [removing, setRemoving] = useState<AiCampaign | null>(null)
  const { access } = useAiChanges()
  // The checks show today's access; the spend is the month on screen.
  const rows = live.campaigns
    .filter((c) => c.assistants.length > 0)
    .map((c) => {
      const shown = month.campaigns.find((m) => m.campaign_id === c.campaign_id)
      return { ...c, spent_usd: shown?.spent_usd ?? 0, requests: shown?.requests ?? 0 }
    })
  const formerly = month.campaigns.filter(
    (c) => c.spent_usd > 0 && !rows.some((r) => r.campaign_id === c.campaign_id),
  )
  // Taps show at once and save one after another, each from the state the previous one left, so
  // quick taps never undo each other and every check stays focusable.
  const [pending, setPending] = useState<Record<string, AiAssistantName[]>>({})
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const saving = useRef(0)
  const assistantsOf = (campaign: AiCampaign) =>
    pending[campaign.campaign_id] ?? campaign.assistants
  const toggle = (campaign: AiCampaign, assistant: AiAssistantName, on: boolean) => {
    const current = assistantsOf(campaign)
    const next = on ? [...current, assistant] : current.filter((a) => a !== assistant)
    if (next.length === 0) return setRemoving(campaign)
    setPending((all) => ({ ...all, [campaign.campaign_id]: next }))
    saving.current += 1
    queue.current = queue.current
      .then(() =>
        access.mutateAsync({
          campaignId: campaign.campaign_id,
          assistants: next,
          cap: campaign.own_cap_usd,
        }),
      )
      .catch(() => undefined)
      .finally(() => {
        saving.current -= 1
        if (saving.current === 0) setPending({})
      })
  }
  const detail = rows.find((r) => r.campaign_id === open) ?? null
  return (
    <section className="ai-section" aria-labelledby="ai-campaigns-title">
      <Title order={2} id="ai-campaigns-title" className="ai-section-title">
        {t('superAdmin.ai.campaigns')}
      </Title>
      {rows.length === 0 ? (
        <Text c="dimmed">{t('superAdmin.ai.noCampaigns')}</Text>
      ) : (
        <ul className="ai-campaigns">
          {rows.map((campaign) => {
            const level = spendLevel(campaign.spent_usd, campaign.cap_usd)
            return (
              <li key={campaign.campaign_id} className="ai-campaign">
                <button
                  type="button"
                  className="ai-campaign-open"
                  onClick={() => setOpen(campaign.campaign_id)}
                  aria-haspopup="dialog"
                >
                  <span className="ai-campaign-name user-copy">{campaign.name}</span>
                  <span className="tw:sr-only">, </span>
                  <span className="ai-campaign-spend" data-level={level}>
                    {t('superAdmin.ai.ofCap', {
                      spent: usd(campaign.spent_usd),
                      cap: usd(campaign.cap_usd),
                    })}
                  </span>
                  <span className="ai-mini" aria-hidden="true">
                    <span
                      data-level={level}
                      style={{
                        width: `${Math.min(campaign.spent_usd / Math.max(campaign.cap_usd, 0.000001), 1) * 100}%`,
                      }}
                    />
                  </span>
                </button>
                <fieldset className="ai-checks">
                  <legend className="tw:sr-only">
                    {t('superAdmin.ai.assistantsOf', { name: campaign.name })}
                  </legend>
                  {aiAssistants.map((assistant) => {
                    const on = assistantsOf(campaign).includes(assistant)
                    // The whole 44px row is the control, not only the box.
                    return (
                      <Checkbox.Card
                        key={assistant}
                        checked={on}
                        onChange={(next) => toggle(campaign, assistant, next)}
                        withBorder={false}
                        className="ai-check"
                        aria-label={assistantName(t, assistant)}
                      >
                        <Checkbox.Indicator size="sm" />
                        <span aria-hidden="true">{assistantName(t, assistant)}</span>
                      </Checkbox.Card>
                    )
                  })}
                </fieldset>
              </li>
            )
          })}
        </ul>
      )}
      {formerly.length > 0 && (
        <Text size="sm" c="dimmed" className="user-copy">
          {t('superAdmin.ai.formerly', {
            list: formerly.map((c) => `${c.name} (${usd(c.spent_usd)})`).join(', '),
          })}
        </Text>
      )}
      {month.library.requests > 0 && (
        <Text size="sm" c="dimmed">
          {t('superAdmin.ai.library', {
            spent: usd(month.library.spent_usd),
            requests: t('superAdmin.ai.requests', { count: month.library.requests }),
          })}
        </Text>
      )}
      {access.isError && (
        <Alert color="red" role="alert">
          {t('superAdmin.actionError')}
        </Alert>
      )}
      <AddCampaign enabled={rows.map((r) => r.campaign_id)} />
      <CampaignSheet
        campaign={detail}
        log={log}
        covered={removing !== null}
        onClose={() => setOpen(null)}
        onRemove={(campaign) => setRemoving(campaign)}
      />
      <Modal
        opened={removing !== null}
        onClose={() => setRemoving(null)}
        title={t('superAdmin.ai.removeTitle', { name: removing?.name ?? '' })}
        centered
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      >
        <Stack gap="md">
          <Text>{t('superAdmin.ai.removeBody')}</Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setRemoving(null)} data-autofocus>
              {t('common.cancel')}
            </Button>
            <Button
              color="red"
              variant="light"
              loading={access.isPending}
              onClick={() =>
                removing &&
                access.mutate(
                  { campaignId: removing.campaign_id, assistants: [], cap: null },
                  {
                    onSuccess: () => {
                      setRemoving(null)
                      setOpen(null)
                    },
                  },
                )
              }
            >
              {t('superAdmin.ai.removeConfirm')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </section>
  )
}

function AddCampaign({ enabled }: { enabled: string[] }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(draft.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [draft])
  const list = useQuery({ ...adminCampaignsQuery(state.user!.id, search), enabled: search !== '' })
  const { access } = useAiChanges()
  const options = (list.data ?? []).filter((c) => !enabled.includes(c.id)).slice(0, 8)
  return (
    <Autocomplete
      label={t('superAdmin.ai.add')}
      description={t('superAdmin.ai.addHint')}
      placeholder={t('superAdmin.campaigns.searchHint')}
      value={draft}
      onChange={setDraft}
      maxLength={100}
      data={options.map((c) => ({ value: c.id, label: c.name }))}
      filter={({ options: all }) => all}
      onOptionSubmit={(id) => {
        setDraft('')
        access.mutate({ campaignId: id, assistants: [...aiAssistants], cap: null })
      }}
      comboboxProps={{ withinPortal: true }}
      className="ai-add"
    />
  )
}

function CampaignSheet({
  campaign,
  log,
  covered,
  onClose,
  onRemove,
}: {
  campaign: AiCampaign | null
  log: AiLogEntry[]
  /** A confirmation is open over the sheet: Escape closes that one only. */
  covered: boolean
  onClose: () => void
  onRemove: (campaign: AiCampaign) => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const usd = useUsd()
  const { access } = useAiChanges()
  const [cap, setCap] = useState<number | string>('')
  const [last, setLast] = useState<string | null>(null)
  // A different campaign opens with its own cap in the field.
  if (campaign && campaign.campaign_id !== last) {
    setLast(campaign.campaign_id)
    setCap(campaign.own_cap_usd ?? '')
  }
  const people = campaign ? spendByMember(log, campaign.campaign_id) : []
  const recent = campaign
    ? log.filter((entry) => entry.campaign_id === campaign.campaign_id).slice(0, 10)
    : []
  const typed = cap === '' ? null : Number(cap)
  const changed = campaign !== null && typed !== campaign.own_cap_usd
  return (
    <Drawer
      opened={campaign !== null}
      onClose={onClose}
      closeOnEscape={!covered}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 'md'}
      title={campaign?.name}
      classNames={{ content: 'ai-sheet', title: 'ai-sheet-title user-copy' }}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      {campaign && (
        <Stack gap="lg">
          <form
            className="ai-cap-form"
            onSubmit={(event) => {
              event.preventDefault()
              access.mutate({
                campaignId: campaign.campaign_id,
                assistants: campaign.assistants,
                cap: typed,
              })
            }}
          >
            <NumberInput
              hideControls
              label={t('superAdmin.ai.ownCap')}
              description={t('superAdmin.ai.ownCapHint')}
              value={cap}
              onChange={setCap}
              min={0}
              max={1000}
              decimalScale={2}
              allowNegative={false}
            />
            {changed && (
              <Button type="submit" loading={access.isPending}>
                {t('superAdmin.ai.saveCap')}
              </Button>
            )}
          </form>
          <div>
            <Title order={3} className="ai-sub-title">
              {t('superAdmin.ai.byPerson')}
            </Title>
            {people.length === 0 ? (
              <Text c="dimmed" size="sm">
                {t('superAdmin.ai.noSpend')}
              </Text>
            ) : (
              <ul className="ai-people">
                {people.map((person) => (
                  <li key={person.user + person.role}>
                    <span className="user-copy">
                      {person.user || t('superAdmin.ai.unknownAccount')}
                      {person.role && (
                        <span className="ai-role">
                          {', '}
                          {t(`superAdmin.ai.role.${person.role}`)}
                        </span>
                      )}
                    </span>
                    <span className="ai-key-count">
                      {t('superAdmin.ai.requests', { count: person.requests })}
                    </span>
                    <span className="ai-key-usd">{usd(person.usd)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <Title order={3} className="ai-sub-title">
              {t('superAdmin.ai.recent')}
            </Title>
            {recent.length === 0 ? (
              <Text c="dimmed" size="sm">
                {t('superAdmin.ai.noRequests')}
              </Text>
            ) : (
              <ul className="ai-log-list">
                {recent.map((entry) => (
                  <LogRow key={entry.id} entry={entry} withDay withoutCampaign />
                ))}
              </ul>
            )}
          </div>
          {access.isError && (
            <Alert color="red" role="alert">
              {t('superAdmin.actionError')}
            </Alert>
          )}
          <Button
            variant="subtle"
            color="red"
            className="ai-remove"
            onClick={() => onRemove(campaign)}
          >
            {t('superAdmin.ai.remove', { name: campaign.name })}
          </Button>
        </Stack>
      )}
    </Drawer>
  )
}
