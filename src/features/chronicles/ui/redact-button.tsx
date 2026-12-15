import { useState } from 'react'
import { Button } from '@mantine/core'
import { Eraser } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * D2 A: the DM erases one entry of a history. It cannot be undone, so the first tap asks and the
 * second erases; leaving the button forgets the question.
 */
export function RedactButton({
  onRedact,
  pending,
}: {
  onRedact: () => Promise<unknown>
  pending: boolean
}) {
  const { t } = useTranslation()
  const [asking, setAsking] = useState(false)
  return (
    <Button
      variant={asking ? 'filled' : 'subtle'}
      color="red"
      size="sm"
      loading={pending}
      leftSection={<Eraser size={16} aria-hidden="true" />}
      onBlur={() => setAsking(false)}
      onClick={() => {
        if (!asking) return setAsking(true)
        setAsking(false)
        void onRedact()
      }}
    >
      {asking ? t('chronicles.redactConfirm') : t('chronicles.redact')}
    </Button>
  )
}
