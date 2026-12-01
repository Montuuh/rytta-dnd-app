import { Alert, Button, Stack } from '@mantine/core'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { spendLevel, type AiMonth } from '../domain/ai'
import { useUsd } from './ai-format'

/** P10 A: the same warning appears in the Administration header. */
export function SpendWarning({ month, link = false }: { month: AiMonth; link?: boolean }) {
  const { t } = useTranslation()
  const usd = useUsd()
  const level = spendLevel(month.spent_usd, month.monthly_cap_usd)
  if (level === 'ok') return null
  return (
    <Alert color={level === 'over' ? 'red' : 'yellow'} role="status" className="ai-warning">
      <Stack gap={4} align="flex-start">
        <span>
          {t(level === 'over' ? 'superAdmin.ai.warnOver' : 'superAdmin.ai.warnNear', {
            spent: usd(month.spent_usd),
            cap: usd(month.monthly_cap_usd),
          })}
        </span>
        {link && (
          <Button component={Link} to="/admin?tab=ai" variant="default" size="sm">
            {t('superAdmin.ai.openTab')}
          </Button>
        )}
      </Stack>
    </Alert>
  )
}
