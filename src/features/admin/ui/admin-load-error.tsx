import { Alert, Button, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'

/** A failed read says so and offers to try again. */
export function AdminLoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <Alert color="red" role="alert">
      <Stack gap="xs" align="flex-start">
        <Text size="sm">{t('superAdmin.error')}</Text>
        <Button size="sm" variant="default" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      </Stack>
    </Alert>
  )
}
