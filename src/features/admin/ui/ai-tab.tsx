import { Suspense, useState } from 'react'
import {
  Alert,
  Button,
  Group,
  Loader,
  Modal,
  Select,
  Stack,
  Switch,
  Text,
  Title,
} from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { adminAiLogQuery, adminAiMonthQuery, useAiChanges } from '../api'
import { projection, recentMonths, stripSegments, type AiMonth } from '../domain/ai'
import { assistantName, useAiDate, useUsd } from './ai-format'
import { SpendWarning } from './ai-warning'
import { AiCampaigns } from './ai-campaigns'
import { AiLog } from './ai-log'
import { AiLimitsPanel } from './ai-limits'
import { lazyPart } from '@/shared/lib/failed-parts'
import { PartBoundary } from '@/shared/ui/part-boundary'
import './ai.css'

// RYT-233: the AI connections feature loads on its own, never with the app shell.
const McpUsagePanel = lazyPart(() =>
  import('@/features/ai-connections').then((module) => ({ default: module.McpUsagePanel })),
)

type Month = AiMonth & { pre: boolean }
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** RYT-196 (P1 A): the IA tab, read top to bottom: the month, the switch, campaigns, log, limits. */
export function AiTab() {
  const { t } = useTranslation()
  const { state } = useAuth()
  const userId = state.user!.id
  const [month, setMonth] = useState<string | null>(null)
  const [now] = useState(() => new Date())
  const current = useQuery(adminAiMonthQuery(userId, null))
  // Another month keeps the page on screen with the previous month's figures until it arrives,
  // so the month picker keeps its focus.
  const shown = useQuery(adminAiMonthQuery(userId, month))
  const log = useQuery(adminAiLogQuery(userId, month))
  const date = useAiDate()
  const data = (shown.data ?? current.data) as Month | undefined
  if (current.isError && !current.data)
    return (
      <Alert color="red" role="alert">
        <Stack gap="xs" align="flex-start">
          <Text size="sm">{t('superAdmin.error')}</Text>
          <Button size="sm" variant="default" onClick={() => void current.refetch()}>
            {t('common.retry')}
          </Button>
        </Stack>
      </Alert>
    )
  if (!current.data || !data) return <Loader size="sm" aria-label={t('common.loading')} />
  const live = current.data as Month
  const months = recentMonths(now)
  return (
    <Stack gap="xl" className="ai-tab">
      {live.pre && <Text className="ai-env">{t('superAdmin.ai.pre')}</Text>}
      <SpendWarning month={live} />
      <KillSwitch month={live} />
      <section className="ai-ledger" aria-labelledby="ai-month-title">
        <Group justify="space-between" align="flex-end" gap="sm" wrap="wrap">
          <Title order={2} id="ai-month-title" className="ai-month-title">
            {date.month(month ? `${month}T00:00:00Z` : data.month_start)}
          </Title>
          <Select
            label={t('superAdmin.ai.month')}
            data={months.map((value, index) => ({
              value,
              label:
                index === 0
                  ? t('superAdmin.ai.thisMonth')
                  : capital(date.month(`${value}T00:00:00Z`)),
            }))}
            value={month ?? months[0]!}
            onChange={(value) => setMonth(!value || value === months[0] ? null : value)}
            allowDeselect={false}
            className="ai-month-select"
            comboboxProps={{ withinPortal: true }}
          />
        </Group>
        {shown.isError && (
          <Alert color="red" role="alert">
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{t('superAdmin.error')}</Text>
              <Button size="sm" variant="default" onClick={() => void shown.refetch()}>
                {t('common.retry')}
              </Button>
            </Stack>
          </Alert>
        )}
        {/* A month that failed to load shows no figures of the month before it. */}
        {!shown.isError && <Ledger month={data} now={now} />}
      </section>
      {!shown.isError && (
        <>
          <AiCampaigns month={data} live={live} log={log.data ?? []} />
          <AiLog
            month={data}
            log={log.data}
            loading={log.isPending}
            failed={log.isError}
            onRetry={() => void log.refetch()}
          />
        </>
      )}
      <AiLimitsPanel month={live} />
      <PartBoundary look="panel">
        <Suspense fallback={<Loader size="sm" aria-label={t('common.loading')} />}>
          <McpUsagePanel />
        </Suspense>
      </PartBoundary>
    </Stack>
  )
}

function Ledger({ month, now }: { month: AiMonth; now: Date }) {
  const { t } = useTranslation()
  const usd = useUsd()
  const date = useAiDate()
  const segments = stripSegments(month)
  const scale = Math.max(month.monthly_cap_usd, month.spent_usd, 0.000001)
  const ahead = projection(month, now)
  const left = month.monthly_cap_usd - month.spent_usd
  // The month resets at the first instant of the next one (UTC).
  const resets = date.date(month.month_end)
  const sentence = !month.current
    ? t('superAdmin.ai.spentPast', { spent: usd(month.spent_usd) })
    : left >= 0
      ? t('superAdmin.ai.left', {
          left: usd(left),
          cap: usd(month.monthly_cap_usd),
          date: resets,
        })
      : t('superAdmin.ai.over', { spent: usd(month.spent_usd), cap: usd(month.monthly_cap_usd) })
  const credit = month.provider_credit_usd
  const summary = segments
    .map((segment) => `${assistantName(t, segment.key)} ${usd(segment.usd)}`)
    .join(', ')
  return (
    <Stack gap="sm">
      <p className="ai-sentence">{sentence}</p>
      <div className="ai-strip-wrap">
        <div
          className="ai-strip"
          role="img"
          aria-label={t('superAdmin.ai.stripLabel', {
            spent: usd(month.spent_usd),
            cap: usd(month.monthly_cap_usd),
            parts: summary || t('superAdmin.ai.nothingYet'),
          })}
        >
          {segments.map((segment) => (
            <span
              key={segment.key}
              className={`ai-seg ai-seg-${segment.key}`}
              style={{ width: `${Math.min(segment.share, 1) * 100}%` }}
            />
          ))}
          {ahead !== null && ahead > month.spent_usd && (
            <span
              className="ai-ahead"
              style={{ left: `${Math.min(ahead / scale, 1) * 100}%` }}
              aria-hidden="true"
            />
          )}
          {/* Past the cap the strip spans the spend, and a solid tick marks where the cap was. */}
          {month.spent_usd > month.monthly_cap_usd && (
            <span
              className="ai-cap-tick"
              style={{ left: `${(month.monthly_cap_usd / scale) * 100}%` }}
              aria-hidden="true"
            />
          )}
        </div>
        <div className="ai-scale" aria-hidden="true">
          <span>{usd(0)}</span>
          <span>{usd(Math.max(month.monthly_cap_usd, month.spent_usd))}</span>
        </div>
      </div>
      {ahead !== null && (
        <Text size="sm" className="ai-ahead-text">
          {t('superAdmin.ai.projection', { usd: usd(ahead) })}
        </Text>
      )}
      <ul className="ai-key" aria-label={t('superAdmin.ai.byAssistant')}>
        {(['forge', 'importer', 'oracle', 'health', 'held'] as const).map((key) => {
          const row = key === 'held' ? null : month.by_assistant.find((r) => r.assistant === key)
          const value = key === 'held' ? month.held_usd : row ? row.spent_usd - row.held_usd : 0
          if (value <= 0 && (key === 'health' || key === 'held')) return null
          return (
            <li key={key}>
              <span className={`ai-swatch ai-seg-${key}`} aria-hidden="true" />
              <span className="ai-key-what">
                <span className="ai-key-name">{assistantName(t, key)}</span>
                {row && (
                  <span className="ai-key-count">
                    {t('superAdmin.ai.requests', { count: row.requests })}
                  </span>
                )}
              </span>
              <span className="ai-key-usd">{usd(value)}</span>
            </li>
          )
        })}
      </ul>
      <Text size="sm" c="dimmed">
        {t('superAdmin.ai.counts', {
          requests: t('superAdmin.ai.requests', { count: month.requests }),
          failures: t('superAdmin.ai.failures', { count: month.failures }),
          refusals: t('superAdmin.ai.refusals', { count: month.refusals }),
        })}
      </Text>
      {credit !== null && month.current && (
        <div className="ai-credit">
          <Text size="sm">
            {t('superAdmin.ai.creditLeft', {
              left: usd(Math.max(credit - month.spent_usd, 0)),
              credit: usd(credit),
            })}
          </Text>
          {month.monthly_cap_usd > credit && (
            <Text size="sm" className="ai-credit-warn">
              {t('superAdmin.ai.capAboveCredit')}
            </Text>
          )}
        </div>
      )}
    </Stack>
  )
}

function KillSwitch({ month }: { month: AiMonth }) {
  const { t } = useTranslation()
  const date = useAiDate()
  const { limits } = useAiChanges()
  const [asking, setAsking] = useState(false)
  const using = month.campaigns.filter((c) => c.assistants.length > 0).length
  const set = (enabled: boolean) =>
    limits.mutate(
      {
        enabled,
        monthlyCap: month.monthly_cap_usd,
        campaignCap: month.campaign_cap_usd,
        playerOracleCap: month.player_oracle_cap_usd,
        requestsPerMinute: month.requests_per_minute,
      },
      { onSuccess: () => setAsking(false) },
    )
  const description = month.enabled
    ? t('superAdmin.ai.inUse', { count: using })
    : month.enabled_changed_at
      ? t(month.enabled_changed_by ? 'superAdmin.ai.offSinceBy' : 'superAdmin.ai.offSince', {
          time: date.when(month.enabled_changed_at),
          who: month.enabled_changed_by ?? '',
        })
      : t('superAdmin.ai.offNow')
  return (
    <div className="ai-switch" data-off={!month.enabled || undefined}>
      <Switch
        size="lg"
        checked={month.enabled}
        onChange={(event) => (event.currentTarget.checked ? set(true) : setAsking(true))}
        label={t(month.enabled ? 'superAdmin.ai.on' : 'superAdmin.ai.off')}
        description={description}
        disabled={limits.isPending}
        labelPosition="left"
        classNames={{ body: 'ai-switch-body', label: 'ai-switch-label' }}
      />
      {limits.isError && !asking && (
        <Text size="sm" c="red" role="alert">
          {t('superAdmin.actionError')}
        </Text>
      )}
      <Modal
        opened={asking}
        onClose={() => setAsking(false)}
        title={t('superAdmin.ai.offTitle')}
        centered
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      >
        <Stack gap="md">
          <Text>{t('superAdmin.ai.offBody')}</Text>
          {limits.isError && (
            <Text size="sm" c="red" role="alert">
              {t('superAdmin.actionError')}
            </Text>
          )}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setAsking(false)} data-autofocus>
              {t('common.cancel')}
            </Button>
            <Button
              color="red"
              variant="light"
              loading={limits.isPending}
              onClick={() => set(false)}
            >
              {t('superAdmin.ai.offConfirm')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </div>
  )
}
