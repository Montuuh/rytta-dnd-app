import { useState, type FormEvent } from 'react'
import { Alert, Button, Group, NumberInput, Stack, Text, Title } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { useAiChanges } from '../api'
import { aiCode, type AiMonth } from '../domain/ai'
import { useAiDate, useUsd } from './ai-format'

type Draft = {
  monthlyCap: number | string
  campaignCap: number | string
  playerOracleCap: number | string
  requestsPerMinute: number | string
  credit: number | string
}
const fromMonth = (month: AiMonth): Draft => ({
  monthlyCap: month.monthly_cap_usd,
  campaignCap: month.campaign_cap_usd,
  playerOracleCap: month.player_oracle_cap_usd,
  requestsPerMinute: month.requests_per_minute,
  credit: month.provider_credit_usd ?? '',
})
const same = (a: Draft, b: Draft) =>
  (Object.keys(a) as (keyof Draft)[]).every((key) => String(a[key]) === String(b[key]))

/** P6 A, P3 B, P11 A: limits and the declared credit as values with one save, and the check. */
export function AiLimitsPanel({ month }: { month: AiMonth }) {
  const { t } = useTranslation()
  const { limits, credit } = useAiChanges()
  const saved = fromMonth(month)
  const [draft, setDraft] = useState<Draft>(saved)
  const [base, setBase] = useState<Draft>(saved)
  const [done, setDone] = useState(false)
  // A change saved elsewhere (or the switch) refreshes the fields while nothing is being edited.
  if (!same(base, saved)) {
    setBase(saved)
    if (same(draft, base)) setDraft(saved)
  }
  const dirty = !same(draft, saved)
  const set = (key: keyof Draft) => (value: number | string) => {
    setDone(false)
    setDraft((current) => ({ ...current, [key]: value }))
  }
  const filled = [
    draft.monthlyCap,
    draft.campaignCap,
    draft.playerOracleCap,
    draft.requestsPerMinute,
  ].every((value) => value !== '')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!filled) return
    const limitsChanged =
      String(draft.monthlyCap) !== String(saved.monthlyCap) ||
      String(draft.campaignCap) !== String(saved.campaignCap) ||
      String(draft.playerOracleCap) !== String(saved.playerOracleCap) ||
      String(draft.requestsPerMinute) !== String(saved.requestsPerMinute)
    try {
      if (limitsChanged)
        await limits.mutateAsync({
          enabled: month.enabled,
          monthlyCap: Number(draft.monthlyCap),
          campaignCap: Number(draft.campaignCap),
          playerOracleCap: Number(draft.playerOracleCap),
          requestsPerMinute: Number(draft.requestsPerMinute),
        })
      if (String(draft.credit) !== String(saved.credit))
        await credit.mutateAsync(draft.credit === '' ? null : Number(draft.credit))
      setDone(true)
    } catch {
      /* The alert below says so. */
    }
  }
  const money = { min: 0, decimalScale: 2, allowNegative: false } as const
  return (
    <section className="ai-section" aria-labelledby="ai-limits-title">
      <Title order={2} id="ai-limits-title" className="ai-section-title">
        {t('superAdmin.ai.limits')}
      </Title>
      <form onSubmit={(event) => void submit(event)} className="ai-limits">
        <div className="ai-limits-grid">
          <NumberInput
            hideControls
            label={t('superAdmin.ai.monthlyCap')}
            value={draft.monthlyCap}
            onChange={set('monthlyCap')}
            max={1000}
            {...money}
          />
          <NumberInput
            hideControls
            label={t('superAdmin.ai.campaignCap')}
            value={draft.campaignCap}
            onChange={set('campaignCap')}
            max={1000}
            {...money}
          />
          <NumberInput
            hideControls
            label={t('superAdmin.ai.playerCap')}
            value={draft.playerOracleCap}
            onChange={set('playerOracleCap')}
            max={100}
            {...money}
          />
          <NumberInput
            hideControls
            label={t('superAdmin.ai.rate')}
            value={draft.requestsPerMinute}
            onChange={set('requestsPerMinute')}
            min={1}
            max={120}
            allowDecimal={false}
            allowNegative={false}
          />
          <NumberInput
            hideControls
            label={t('superAdmin.ai.credit')}
            description={t('superAdmin.ai.creditHint')}
            value={draft.credit}
            onChange={set('credit')}
            max={10000}
            {...money}
          />
        </div>
        <div role="status" aria-live="polite">
          {done && !dirty && <Text size="sm">{t('superAdmin.ai.saved')}</Text>}
        </div>
        {(limits.isError || credit.isError) && (
          <Alert color="red" role="alert">
            {t('superAdmin.actionError')}
          </Alert>
        )}
        {dirty && (
          <Group gap="sm">
            <Button type="submit" loading={limits.isPending || credit.isPending} disabled={!filled}>
              {t('superAdmin.ai.saveLimits')}
            </Button>
            <Button variant="default" onClick={() => setDraft(saved)}>
              {t('superAdmin.ai.discard')}
            </Button>
          </Group>
        )}
      </form>
      <Connection month={month} />
    </section>
  )
}

function Connection({ month }: { month: AiMonth }) {
  const { t } = useTranslation()
  const usd = useUsd()
  const date = useAiDate()
  const { check } = useAiChanges()
  const { i18n } = useTranslation()
  const decimal = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 })
  const last = month.last_check
  const missing = 3 - month.tiers.length
  return (
    <Stack gap="sm" className="ai-connection">
      <Title order={3} className="ai-sub-title">
        {t('superAdmin.ai.connection')}
      </Title>
      {/* After a failed check its own line says what happened; the older result would contradict it. */}
      {!(check.data && !check.data.ok) && (
        <Text size="sm">
          {last
            ? t(last.state === 'settled' ? 'superAdmin.ai.lastOk' : 'superAdmin.ai.lastFailed', {
                when: date.when(last.at),
                seconds: decimal.format(last.seconds ?? 0),
                cost: usd(last.cost_usd),
                reason: t(`superAdmin.ai.code.${aiCode(last.error)}`),
              })
            : t('superAdmin.ai.neverChecked')}
        </Text>
      )}
      {missing > 0 && (
        <Text size="sm" className="ai-credit-warn">
          {t('superAdmin.ai.tiersMissing', { count: missing })}
        </Text>
      )}
      <div role="status" aria-live="polite">
        {check.data && (
          <Text size="sm" className={check.data.ok ? 'ai-ok' : 'ai-credit-warn'}>
            {check.data.ok
              ? t('superAdmin.ai.checkOk')
              : t('superAdmin.ai.checkFailed', {
                  reason: t(`superAdmin.ai.code.${aiCode(check.data.code)}`),
                })}
          </Text>
        )}
      </div>
      <Button
        variant="default"
        loading={check.isPending}
        onClick={() => check.mutate()}
        className="ai-check-button"
      >
        {t('superAdmin.ai.check')}
      </Button>
    </Stack>
  )
}
