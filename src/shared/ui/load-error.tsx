import type { ReactNode } from 'react'
import { Button, Loader } from '@mantine/core'
import { CloudOff, WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import './load-error.css'

/**
 * "This could not be loaded, retry": the one notice for whatever was asked for and did not come, in the
 * place it would take. `error` picks what it says: without a connection it loads by itself later, and
 * without access there is nothing to retry. What failed because somebody acted (a save, a purchase) is
 * said by that action, not here.
 */
export function LoadError({
  error,
  title,
  hint,
  forbidden,
  look = 'panel',
  heading: Heading = 'p',
  retryLabel,
  busy = false,
  onRetry,
  className,
}: {
  error?: unknown
  /** What did not come, in the reader's words. */
  title?: string
  hint?: string
  /** What to say to who has no access here; without it, the way back to the campaigns. */
  forbidden?: string
  /** `panel` where the whole content would be; `line` for one part of a form or a list. */
  look?: 'panel' | 'line'
  heading?: 'h1' | 'p'
  retryLabel?: string
  busy?: boolean
  onRetry: () => void
  className?: string
}) {
  const { t } = useTranslation()
  const reason = error instanceof Error ? error.message : ''
  const denied = reason === 'forbidden'
  const gone = reason === 'gone' || reason === 'not-found'
  const offline = error != null && !denied && !gone && !navigator.onLine
  const line = look === 'line'
  let words = title ?? t('query.error')
  let more: string | null = hint ?? t('query.hint')
  let action: ReactNode = (
    <Button
      variant={line ? 'subtle' : 'light'}
      className="load-error-retry"
      // Not `loading`: a disabled button would drop the focus while it waits.
      aria-disabled={busy || undefined}
      rightSection={busy ? <Loader size={16} aria-hidden="true" /> : undefined}
      onClick={onRetry}
    >
      {retryLabel ?? t('common.retry')}
    </Button>
  )
  if (denied || gone) {
    words = denied ? (forbidden ?? t('query.forbidden')) : t('query.notFound')
    more = null
    action =
      denied && forbidden ? null : (
        <Button component={Link} to="/" variant={line ? 'subtle' : 'light'}>
          {t('campaign.back')}
        </Button>
      )
  } else if (offline && !line) {
    words = t('query.offlineTitle')
    more = t('query.offlineHint')
  }
  const Icon = offline ? WifiOff : CloudOff
  return (
    <div
      className={className ? `load-error ${className}` : 'load-error'}
      data-look={look}
      role={offline ? 'status' : 'alert'}
    >
      <Icon size={line ? 18 : 28} aria-hidden="true" className="load-error-icon" />
      <Heading className="load-error-title">{words}</Heading>
      {more && !line && <p className="load-error-hint">{more}</p>}
      {action}
    </div>
  )
}
