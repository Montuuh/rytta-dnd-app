import { Button } from '@mantine/core'
import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useStopShowing } from '../api'
import type { LiveShow } from '../domain/shows'
import { clearNotice, sayNotice } from './notice-store'
import './stop.css'

/** How many have opened it. Quiet until somebody has, and a tick only when all have. */
export function OpenCount({ people }: { people: readonly { open: boolean }[] }) {
  const { t } = useTranslation()
  const total = people.length
  const opened = people.filter(({ open }) => open).length
  const state = opened === 0 ? 'none' : opened < total ? 'some' : 'all'
  return (
    <span className="show-count" data-state={state}>
      {state === 'all' && <Check size={14} strokeWidth={3.6} aria-hidden="true" />}
      <span aria-hidden="true">{`${opened}/${total}`}</span>
      <span className="visually-hidden">{t('showing.openCount', { opened, total })}</span>
    </span>
  )
}

/** "Dejar de mostrar": at once, without asking. For a moment it can be undone. */
export function Stop({
  campaignId,
  show,
  name,
  still,
  onStopped,
}: {
  campaignId: string
  show: Pick<LiveShow, 'id' | 'for_all' | 'keep' | 'people'>
  /** What it stops, where there are several. */
  name?: string
  /** What is here has just taken the place of another: a press now was meant for that one. */
  still: () => boolean
  onStopped: () => void
}) {
  const { t } = useTranslation()
  const stop = useStopShowing(campaignId)
  const press = async () => {
    if (stop.isPending || still()) return
    clearNotice()
    try {
      await stop.mutateAsync(show.id)
    } catch {
      // It stays, and says so.
      return
    }
    const people = show.for_all ? null : show.people.map(({ user_id }) => user_id)
    sayNotice(t('showing.nowStopped'), {
      // Whoever had it may all have gone on to something else.
      undo: people?.length === 0 ? null : { showId: show.id, people, keep: show.keep },
    })
    onStopped()
  }
  return (
    <div className="show-stop">
      <span className="show-problem" role="alert">
        {stop.isError ? t('showing.error.stop') : ''}
      </span>
      <Button
        variant="default"
        aria-disabled={stop.isPending || undefined}
        aria-label={name && !stop.isError ? `${t('showing.stop')}: ${name}` : undefined}
        onClick={() => void press()}
      >
        {t(stop.isError ? 'common.retry' : 'showing.stop')}
      </Button>
    </div>
  )
}
