import { useId, useState } from 'react'
import {
  Alert,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Title,
} from '@mantine/core'
import { Download } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  byDay,
  failed,
  filterLog,
  logCsv,
  monthKey,
  type AiLogEntry,
  type AiLoggedAssistant,
  type AiMonth,
} from '../domain/ai'
import { assistantName, problemText, useAiDate, useUsd } from './ai-format'

const PAGE = 60

/** P7 A, P8 A, P13 A: the month's requests and refusals by day, filtered, never their text. */
export function AiLog({
  month,
  log,
  loading,
  failed: loadFailed,
  onRetry,
}: {
  month: AiMonth
  log: AiLogEntry[] | undefined
  loading: boolean
  failed: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation()
  const date = useAiDate()
  const [problems, setProblems] = useState('all')
  const [campaignId, setCampaignId] = useState<string | null>(null)
  const [assistant, setAssistant] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)
  const entries = filterLog(log ?? [], {
    failures: problems === 'problems',
    campaignId,
    assistant: assistant as AiLoggedAssistant | null,
  })
  const campaigns = [
    ...new Map(
      (log ?? [])
        .filter((e) => e.campaign_id && e.campaign)
        .map((e) => [e.campaign_id!, e.campaign!]),
    ),
  ]
  const download = () => {
    // The whole month, whatever the filters show.
    const url = URL.createObjectURL(
      new Blob([logCsv(log ?? [])], { type: 'text/csv;charset=utf-8' }),
    )
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `rytta-ai-${monthKey(month.month_start).slice(0, 7)}.csv`
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <section className="ai-section" aria-labelledby="ai-log-title">
      <Group justify="space-between" align="center" gap="sm">
        <Title order={2} id="ai-log-title" className="ai-section-title">
          {t('superAdmin.ai.log')}
        </Title>
        <Button
          variant="default"
          leftSection={<Download size={18} aria-hidden="true" />}
          onClick={download}
          disabled={!log?.length}
        >
          {t('superAdmin.ai.csv')}
        </Button>
      </Group>
      {!!log?.length && (
        <div className="ai-filters">
          <SegmentedControl
            value={problems}
            onChange={(value) => {
              setProblems(value)
              setShown(PAGE)
            }}
            data={[
              { value: 'all', label: t('superAdmin.ai.all') },
              { value: 'problems', label: t('superAdmin.ai.problems') },
            ]}
            aria-label={t('superAdmin.ai.log')}
          />
          <Select
            label={t('superAdmin.ai.campaign')}
            placeholder={t('superAdmin.ai.anyCampaign')}
            data={campaigns.map(([value, label]) => ({ value, label }))}
            value={campaignId}
            onChange={(value) => {
              setCampaignId(value)
              setShown(PAGE)
            }}
            clearable
            comboboxProps={{ withinPortal: true }}
          />
          <Select
            label={t('superAdmin.ai.assistantFilter')}
            placeholder={t('superAdmin.ai.anyAssistant')}
            data={(['forge', 'importer', 'oracle', 'health'] as const).map((value) => ({
              value,
              label: assistantName(t, value),
            }))}
            value={assistant}
            onChange={(value) => {
              setAssistant(value)
              setShown(PAGE)
            }}
            clearable
            comboboxProps={{ withinPortal: true }}
          />
        </div>
      )}
      {loadFailed ? (
        <Alert color="red" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t('superAdmin.error')}</Text>
            <Button size="sm" variant="default" onClick={onRetry}>
              {t('common.retry')}
            </Button>
          </Stack>
        </Alert>
      ) : loading ? (
        <Loader size="sm" aria-label={t('common.loading')} />
      ) : entries.length === 0 ? (
        <Text c="dimmed">
          {t(log?.length ? 'superAdmin.ai.noMatch' : 'superAdmin.ai.noRequests')}
        </Text>
      ) : (
        <Stack gap="md">
          {byDay(entries.slice(0, shown)).map((group) => (
            <div key={group.day}>
              <h3 className="ai-day">{date.day(group.entries[0]!.at)}</h3>
              <ul className="ai-log-list">
                {group.entries.map((entry) => (
                  <LogRow key={entry.id} entry={entry} />
                ))}
              </ul>
            </div>
          ))}
          {entries.length > shown && (
            <Button variant="default" onClick={() => setShown((n) => n + PAGE)}>
              {t('superAdmin.ai.more', { count: entries.length - shown })}
            </Button>
          )}
        </Stack>
      )}
    </section>
  )
}

/** One request or refusal; opening it shows the account's email, the tokens and the timing. */
export function LogRow({
  entry,
  withDay = false,
  withoutCampaign = false,
}: {
  entry: AiLogEntry
  withDay?: boolean
  /** Inside a campaign's sheet the campaign name is already its title. */
  withoutCampaign?: boolean
}) {
  const { t } = useTranslation()
  const usd = useUsd()
  const date = useAiDate()
  const [open, setOpen] = useState(false)
  const detailId = useId()
  const { i18n } = useTranslation()
  const decimal = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 })
  const problem = problemText(t, entry)
  const where = withoutCampaign
    ? assistantName(t, entry.assistant)
    : entry.campaign
      ? t('superAdmin.ai.inCampaign', {
          assistant: assistantName(t, entry.assistant),
          campaign: entry.campaign,
        })
      : entry.assistant === 'health'
        ? assistantName(t, 'health')
        : t('superAdmin.ai.inLibrary', { assistant: assistantName(t, entry.assistant) })
  const who = [
    entry.user ?? t('superAdmin.ai.unknownAccount'),
    entry.role ? t(`superAdmin.ai.role.${entry.role}`) : null,
  ]
    .filter(Boolean)
    .join(', ')
  const seconds =
    entry.settled_at && entry.type === 'request'
      ? (Date.parse(entry.settled_at) - Date.parse(entry.at)) / 1000
      : null
  return (
    <li className="ai-row" data-problem={failed(entry) || undefined}>
      <button
        type="button"
        className="ai-row-main"
        aria-expanded={open}
        aria-controls={detailId}
        data-day={withDay || undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="ai-row-time">{withDay ? date.stamp(entry.at) : date.time(entry.at)}</span>
        <span className="ai-row-what">
          <span className="ai-row-title user-copy">{where}</span>
          <span className="ai-row-who user-copy">{who}</span>
          {problem && (
            <span className="ai-row-problem">
              {entry.type === 'refusal' && entry.count > 1
                ? t('superAdmin.ai.refusedTimes', { count: entry.count, reason: problem })
                : entry.type === 'refusal'
                  ? t('superAdmin.ai.refusedOnce', { reason: problem })
                  : problem}
            </span>
          )}
        </span>
        <span className="ai-row-usd">{entry.type === 'refusal' ? '—' : usd(entry.cost_usd)}</span>
      </button>
      <div id={detailId} hidden={!open} className="ai-row-detail">
        <dl className="admin-facts">
          <dt>{t('superAdmin.accounts.email')}</dt>
          <dd className="user-copy">{entry.email ?? '—'}</dd>
          {entry.type === 'request' && (
            <>
              <dt>{t('superAdmin.ai.tokens')}</dt>
              <dd>
                {t('superAdmin.ai.tokenLine', {
                  input: entry.input_tokens,
                  output: entry.output_tokens,
                  cached: entry.cache_read_tokens + entry.cache_write_tokens,
                })}
              </dd>
              <dt>{t('superAdmin.ai.state')}</dt>
              <dd>
                {t(`superAdmin.ai.stateName.${entry.state}`)}
                {entry.mode === 'batch' ? `, ${t('superAdmin.ai.batch')}` : ''}
              </dd>
              {seconds !== null && (
                <>
                  <dt>{t('superAdmin.ai.took')}</dt>
                  <dd>
                    {t('superAdmin.ai.seconds', {
                      count: Math.round(seconds * 10) / 10,
                      value: decimal.format(seconds),
                    })}
                  </dd>
                </>
              )}
            </>
          )}
        </dl>
      </div>
    </li>
  )
}
