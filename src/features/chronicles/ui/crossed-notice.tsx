import { useState } from 'react'
import { Button, Text } from '@mantine/core'
import { LayoutGrid, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

const seenKey = (campaignId: string) => `rytta.threads.crossed.${campaignId}`

/**
 * RYT-274, F5 A: a map placed by hand by something else has its factions' frames laid over each
 * other. The line offers to rearrange it, and nothing moves until someone presses it.
 */
export function CrossedNotice({
  campaignId,
  busy,
  onRearrange,
}: {
  campaignId: string
  busy: boolean
  onRearrange: () => void
}) {
  const { t } = useTranslation()
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(seenKey(campaignId)) !== null
    } catch {
      return false
    }
  })
  if (seen) return null
  return (
    <div className="thr-convert-notice" role="status">
      <LayoutGrid size={16} aria-hidden="true" />
      <Text size="sm" className="thr-convert-text">
        {t('threads.crossed.notice')}
      </Text>
      <Button
        size="sm"
        variant="light"
        data-disabled={busy || undefined}
        aria-disabled={busy || undefined}
        onClick={onRearrange}
      >
        {t('threads.crossed.do')}
      </Button>
      <Button
        size="sm"
        variant="subtle"
        color="gray"
        leftSection={<X size={14} aria-hidden="true" />}
        onClick={(event) => {
          // The button goes away with the line: the keyboard goes on from the tools below it.
          event.currentTarget
            .closest('.thr-board')
            ?.querySelector<HTMLElement>('.thr-toolbar button:not(:disabled)')
            ?.focus({ preventScroll: true })
          try {
            localStorage.setItem(seenKey(campaignId), '1')
          } catch {
            // Without storage the line simply comes back next time.
          }
          setSeen(true)
        }}
      >
        {t('threads.convert.notNow')}
      </Button>
    </div>
  )
}
