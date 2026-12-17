import { useState } from 'react'
import { Button, SegmentedControl, Text, Title } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { usageQuery } from '../api'
import { byTool } from '../domain/usage'
import './ai-connections.css'

const ranges = [7, 30, 90] as const

/**
 * RYT-237: for super admins, how members' own AI apps use Rytta: calls per tool, and per tool and
 * campaign with their outcomes. Counts only; no member, target or content.
 */
export function McpUsagePanel() {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const [days, setDays] = useState<(typeof ranges)[number]>(30)
  const usage = useQuery(usageQuery(state.user!.id, days))
  const number = new Intl.NumberFormat(i18n.language)
  const tools = usage.data ? byTool(usage.data.rows) : []
  const calls = tools.reduce((sum, tool) => sum + tool.calls, 0)

  return (
    <section className="ai-usage" aria-labelledby="mcp-usage-title">
      <div className="ai-usage-head">
        <Title order={2} id="mcp-usage-title" className="ai-month-title">
          {t('superAdmin.mcp.title')}
        </Title>
        <SegmentedControl
          aria-label={t('superAdmin.mcp.range', { days })}
          value={String(days)}
          onChange={(value) => setDays(Number(value) as (typeof ranges)[number])}
          data={ranges.map((value) => ({
            value: String(value),
            label: t(`superAdmin.mcp.days${value}`),
          }))}
        />
      </div>
      {usage.isError ? (
        <Text role="alert">
          {t('superAdmin.mcp.error')}{' '}
          <Button size="xs" variant="default" onClick={() => void usage.refetch()}>
            {t('common.retry')}
          </Button>
        </Text>
      ) : usage.isPending ? (
        <Text className="ai-consent-help">{t('common.loading')}</Text>
      ) : (
        <>
          <Text className="tabular">
            {t('superAdmin.mcp.totals', {
              calls: number.format(calls),
              members: number.format(usage.data.members),
              connections: number.format(usage.data.connections),
            })}
          </Text>
          {tools.length === 0 ? (
            <Text className="ai-consent-help">{t('superAdmin.mcp.empty')}</Text>
          ) : (
            <>
              <h3 className="ai-campaign-subtitle">{t('superAdmin.mcp.byTool')}</h3>
              <ul className="ai-usage-list">
                {tools.map((tool) => (
                  <li key={tool.tool} className="ai-usage-row">
                    <code className="ai-usage-tool">{tool.tool}</code>
                    <span className="ai-usage-meta">
                      {t('superAdmin.mcp.inCampaigns', { count: tool.campaigns })}
                    </span>
                    <span className="ai-usage-calls tabular">{number.format(tool.calls)}</span>
                  </li>
                ))}
              </ul>
              <h3 className="ai-campaign-subtitle">{t('superAdmin.mcp.byCampaign')}</h3>
              <ul className="ai-usage-list">
                {usage.data.rows.map((row) => (
                  <li
                    key={`${row.tool}-${row.campaign_id ?? 'none'}`}
                    className="ai-usage-row ai-usage-row-wide"
                  >
                    <span className="ai-usage-name">
                      <code className="ai-usage-tool">{row.tool}</code>
                      <span className="ai-usage-meta user-copy">
                        {row.campaign_name || t('superAdmin.mcp.noCampaign')}
                      </span>
                    </span>
                    <span className="ai-usage-meta tabular">
                      {t('superAdmin.mcp.outcomes', {
                        ok: row.ok,
                        pending: row.pending,
                        refused: row.refused,
                        limited: row.rate_limited,
                        errors: row.errors,
                      })}
                    </span>
                    <span className="ai-usage-calls tabular">{number.format(row.calls)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  )
}
