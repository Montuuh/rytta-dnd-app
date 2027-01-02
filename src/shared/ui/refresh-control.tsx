import { useEffect, useId, useState } from 'react'
import { ActionIcon, Group, Text } from '@mantine/core'
import { RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { relativeTime } from '@/shared/lib/relative-time'

/** Compact refresh action: an icon button that spins while what it asked for comes, preceded by a visible
 * relative "updated" stamp so freshness never depends on hover. What the screen reads by itself does not move it:
 * in a fight that is at each blow. */
export function RefreshControl({
  onRefresh,
  fetching,
  updatedAt,
  label,
  asked = 0,
}: {
  onRefresh: () => void
  fetching: boolean
  updatedAt?: number
  label?: string
  /** Goes up each time the screen was asked to refresh in another way, such as the pull. */
  asked?: number
}) {
  const { t, i18n } = useTranslation()
  const stampId = useId()
  const [pressed, setPressed] = useState(false)
  const [was, setWas] = useState(fetching)
  if (was !== fetching) {
    setWas(fetching)
    if (!fetching) setPressed(false)
  }
  const [heard, setHeard] = useState(asked)
  if (heard !== asked) {
    setHeard(asked)
    setPressed(true)
  }
  const busy = pressed && fetching
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  const stamp =
    updatedAt && updatedAt > 0
      ? (relativeTime(updatedAt, Math.max(now, updatedAt), i18n.language) ?? t('common.justNow'))
      : null
  return (
    <Group gap={4} wrap="nowrap" className="refresh-control">
      {stamp && (
        <Text size="xs" c="dimmed" className="refresh-stamp" aria-live="off" id={stampId}>
          {busy ? t('common.refreshing') : t('common.checkedAgo', { time: stamp })}
        </Text>
      )}
      <ActionIcon
        variant="subtle"
        size={44}
        aria-label={label ?? t('hub.refresh')}
        // Phone page heads hide the stamp text; the button still announces it.
        aria-describedby={stamp ? stampId : undefined}
        title={label ?? t('hub.refresh')}
        aria-busy={busy || undefined}
        onClick={() => {
          setPressed(true)
          onRefresh()
        }}
        className="refresh-button"
        data-fetching={busy || undefined}
      >
        <RefreshCw size={20} aria-hidden="true" />
      </ActionIcon>
    </Group>
  )
}
