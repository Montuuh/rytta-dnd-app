import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { UnstyledButton } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import { useDmShows, useSendShow, useTidyFormer } from '../api'
import type { DmShows } from '../domain/shows'
import type { Stopped } from '../domain/undo'
import { clearNotice, movedShown, useNotice } from './notice-store'
import './show-notice.css'

const readMs = 4000
const undoMs = 8000
/** As it comes and as it goes the notice is there and does nothing: a press that was meant for what is
 * under it never undoes, and one that was meant for it never lands on what is under it. */
const stillMs = 450

/** Where the header ends now: its height is that of its letters, and it leaves with the page. */
const headerEdge = () =>
  // By its rows: in the DM's fight the first one stays and the header has no box of its own.
  Math.max(
    0,
    ...[...document.querySelectorAll('.app-header > *')].map(
      (row) => row.getBoundingClientRect().bottom,
    ),
  )

/** RYT-266: "Mostrado a Bruna", "Ya no se muestra · Deshacer". */
export function ShowNotice({ campaignId }: { campaignId: string }): ReactNode {
  const notice = useNotice()
  const quiet = notice?.quiet
  useEffect(() => {
    if (!quiet) return
    const timer = window.setTimeout(clearNotice, readMs)
    return () => window.clearTimeout(timer)
  }, [quiet, notice?.at])
  return (
    <>
      <p className="visually-hidden show-notice-said" role="status">
        {notice?.words}
      </p>
      {notice && !quiet && (
        <Shown key={notice.at} campaignId={campaignId} words={notice.words} undo={notice.undo} />
      )}
    </>
  )
}

function Shown({
  campaignId,
  words,
  undo,
}: {
  campaignId: string
  words: string
  undo: Stopped | null
}) {
  const [phase, setPhase] = useState<'coming' | 'here' | 'going'>('coming')
  const [kept, setKept] = useState(false)
  const [below] = useState(headerEdge)
  useEffect(() => {
    if (phase !== 'coming') return
    const timer = window.setTimeout(() => setPhase('here'), stillMs)
    return () => window.clearTimeout(timer)
  }, [phase])
  useEffect(() => {
    // Somebody is on it, or it is on its way: it waits.
    if (phase !== 'here' || kept) return
    const timer = window.setTimeout(() => setPhase('going'), undo ? undoMs : readMs)
    return () => window.clearTimeout(timer)
  }, [phase, kept, undo])
  useEffect(() => {
    if (phase !== 'going') return
    const timer = window.setTimeout(clearNotice, stillMs)
    return () => window.clearTimeout(timer)
  }, [phase])
  return (
    <div
      className="show-notice"
      style={{ '--under': `${below}px` } as CSSProperties}
      data-phase={phase}
      data-undo={undo ? '' : undefined}
      onPointerEnter={() => setKept(true)}
      onPointerLeave={() => setKept(false)}
      onFocus={() => setKept(true)}
      onBlur={() => setKept(false)}
    >
      <p className="user-copy" aria-hidden="true">
        {words}
      </p>
      {undo && (
        <Undo
          campaignId={campaignId}
          undo={undo}
          live={phase === 'here'}
          onBusy={setKept}
          onOver={() => setPhase('going')}
        />
      )}
    </div>
  )
}

const idsOf = (state: DmShows | undefined) => state?.live.map(({ id }) => id)

function Undo({
  campaignId,
  undo: { showId, people, keep },
  live,
  onBusy,
  onOver,
}: {
  campaignId: string
  undo: Stopped
  live: boolean
  onBusy: (busy: boolean) => void
  onOver: () => void
}) {
  const { t } = useTranslation()
  const sender = useSendShow<null>(campaignId, `undo:${showId}`)
  const tidy = useTidyFormer(campaignId)
  const { data } = useDmShows(campaignId)
  const [before] = useState(() => idsOf(data))
  // Something else was shown meanwhile, here or by another DM: undoing would take its place.
  const since = sender.phase === 'idle' && idsOf(data)?.some((id) => !before?.includes(id))
  const over = useRef(onOver)
  useEffect(() => {
    over.current = onOver
  })
  useEffect(() => {
    if (since) over.current()
  }, [since])
  const press = async () => {
    if (!live || since || sender.phase !== 'idle') return
    onBusy(true)
    const shown = await sender.send(
      () => Promise.resolve(null),
      () => ({ what: { again: showId }, people, keep }),
      null,
    )
    onBusy(false)
    if (!shown) return
    if (shown.show) {
      movedShown(showId, shown.show.id)
      void tidy(showId, shown.show.id)
    }
    ignoreSecondTap()
    clearNotice()
    focusWhenReady(
      () =>
        document.querySelector<HTMLElement>('.show-here button, .show-strip .show-stop button') ??
        document.getElementById('main-content'),
      { preventScroll: true },
    )
  }
  return (
    <>
      {sender.failure && (
        <p className="show-notice-problem" role="alert" key={sender.failures}>
          {t(
            sender.failure === 'people'
              ? 'showing.error.undoPeople'
              : `showing.error.${sender.failure}`,
          )}
        </p>
      )}
      {sender.failure !== 'people' && (
        <UnstyledButton
          className="show-notice-undo"
          aria-disabled={!live || since || sender.phase !== 'idle' || undefined}
          onClick={() => void press()}
        >
          {t(
            sender.phase !== 'idle'
              ? 'showing.sending'
              : sender.failure
                ? 'common.retry'
                : 'showing.undo',
          )}
        </UnstyledButton>
      )}
    </>
  )
}
