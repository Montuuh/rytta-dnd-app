import { useEffect, useRef, useState } from 'react'
import { ActionIcon, Button, Loader, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { PackageCheck, Undo2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import {
  campaignStartQuery,
  CampaignStartError,
  useCampaignStartChange,
  useUndoStarterItems,
} from '@/features/campaigns'
import { newRequestId } from '@/shared/lib/request-id'
import './starter-notice.css'

/**
 * RYT-246 (C5 C): while the start notice of a new campaign is open, one line on top of the
 * storeroom says how many basic items came in, with Deshacer (archives exactly those items) and a
 * close control. The notice is stored per campaign, so it stays across reloads until one of the
 * two. `onLeave` gets what Deshacer did (or null after closing) once the line is gone; the page
 * announces it and takes focus back to the storeroom heading.
 */
export function StarterNotice({
  campaignId,
  onLeave,
}: {
  campaignId: string
  onLeave: (said: string | null) => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const start = useQuery(campaignStartQuery(state.user!.id, campaignId))
  const close = useCampaignStartChange(campaignId)
  const undo = useUndoStarterItems(campaignId)
  // One Deshacer intent, one request id: pressing it again while it runs never archives twice.
  const requestId = useRef<string | null>(null)
  const [gone, setGone] = useState(false)
  const [announced, setAnnounced] = useState('')
  const record = start.data
  const shown = !gone && !!record && record.starter_notice === 'open' && record.starter_count > 0
  const text = record ? t('start.notice.text', { count: record.starter_count }) : ''
  useEffect(() => {
    if (!shown) return
    const timer = window.setTimeout(() => setAnnounced(text), 100)
    return () => window.clearTimeout(timer)
  }, [shown, text])
  if (!shown) return null
  const busy = close.isPending || undo.isPending
  const failure = undo.error ?? close.error
  const reason = failure instanceof CampaignStartError ? failure.reason : 'unavailable'
  return (
    <div className="starter-notice">
      <PackageCheck size={20} aria-hidden="true" className="starter-notice-icon" />
      <div className="starter-notice-body">
        {/* The line is its own polite live region: it mounts empty and takes its words a moment
            later, so a screen reader hears that items came in. */}
        <Text fw={600} className="starter-notice-text" role="status">
          {announced || '\u00a0'}
        </Text>
        <Button
          variant="subtle"
          className="starter-notice-undo"
          leftSection={
            undo.isPending ? <Loader size={14} /> : <Undo2 size={16} aria-hidden="true" />
          }
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return
            requestId.current ??= newRequestId()
            undo.mutate(
              { requestId: requestId.current },
              {
                onSuccess: (result) => {
                  requestId.current = null
                  setGone(true)
                  onLeave(
                    result.changed_count > 0
                      ? t('start.notice.undone', { count: result.changed_count })
                      : t('start.notice.nothing'),
                  )
                },
                // Refused or failed: nothing was archived, so a new press is a new intent.
                onError: () => {
                  requestId.current = null
                },
              },
            )
          }}
        >
          {t('start.notice.undo')}
        </Button>
        {failure && (
          <Text size="sm" c="red" role="alert" className="starter-notice-error">
            {t(`start.error.${reason}`)}
          </Text>
        )}
      </div>
      <ActionIcon
        variant="subtle"
        size={44}
        className="starter-notice-close"
        aria-label={t('start.notice.close')}
        title={t('start.notice.close')}
        aria-disabled={busy || undefined}
        onClick={() => {
          if (busy) return
          close.mutate('close_notice', {
            onSuccess: () => {
              setGone(true)
              onLeave(null)
            },
          })
        }}
      >
        <X size={18} aria-hidden="true" />
      </ActionIcon>
    </div>
  )
}
