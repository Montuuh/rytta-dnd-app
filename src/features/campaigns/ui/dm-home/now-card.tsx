import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Loader, UnstyledButton } from '@mantine/core'
import { ArrowRight, ChevronDown, ChevronRight, PenLine, Swords } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import type { DmNowLine, DmNowMain, DmNowView } from '../../domain/dm-now'
import { QueryFeedback } from '../feedback'
import './dm-home.css'

export type Elapsed = { short: string; label: string }
/** A first session: one line of fact, and the next preparation step when it is the filled action. */
export type FirstSession = { fact: string; prep: { label: string; href: string } | null }

/**
 * RYT-255 (M1–M4): "Ahora", drawn from `dmNow` and nothing else. One card, then thin lines under
 * it for what else is live. The card's filled action is the one `view.filled` names.
 */
export function NowCard({
  view,
  campaignId,
  scene,
  party,
  elapsed,
  start,
  onAddNote,
  retry,
  first,
  renderSettle,
  headingId,
}: {
  view: DmNowView
  campaignId: string
  /** What the last session record left as the next scene, shown while a session is open. */
  scene: string
  /** The compact party row for a fight. */
  party: ReactNode
  elapsed: (openedAt: string) => Elapsed
  start: { run: () => void; pending: boolean; failed: boolean }
  onAddNote: () => void
  retry: { fight: () => void; session: () => void; thread: () => void }
  first: FirstSession
  /** The "Ahora" heading (focusable with tabIndex -1): where focus goes when the card changes. */
  headingId: string
  /** A rest line, settled in place like a "Te esperan" row. */
  renderSettle: (line: Extract<DmNowLine, { kind: 'rest' }>) => ReactNode
}) {
  const { t } = useTranslation()
  const base = `/campaign/${campaignId}`
  // When the card changes state under the DM's focus (Empezar sesión becomes the open session),
  // the "Ahora" heading takes focus before the frame is painted: never the page, and never the
  // new state's action (one more Enter must not act). Loading the page never moves focus.
  const stack = useRef<HTMLDivElement>(null)
  const focusInside = useRef(false)
  const shownKind = useRef(view.main.kind)
  useLayoutEffect(() => {
    const changed = shownKind.current !== view.main.kind
    shownKind.current = view.main.kind
    const active = document.activeElement
    if (!changed || !focusInside.current) return
    if (active && active !== document.body && active.isConnected) return
    document.getElementById(headingId)?.focus()
  }, [view.main.kind, headingId])
  return (
    <div
      className="dm-now-stack"
      ref={stack}
      onFocus={() => {
        focusInside.current = true
      }}
      onBlur={(event) => {
        if (event.relatedTarget)
          focusInside.current = stack.current?.contains(event.relatedTarget) ?? false
      }}
    >
      <MainCard
        main={view.main}
        filled={view.filled}
        base={base}
        scene={scene}
        party={party}
        elapsed={elapsed}
        start={start}
        onAddNote={onAddNote}
        retry={retry}
        first={first}
      />
      {view.lines.length > 0 && (
        <ul className="dm-now-lines">
          {view.lines.map((line) => {
            if (line.kind === 'rest') return renderSettle(line)
            if (line.kind === 'session') {
              const time = elapsed(line.openedAt)
              return (
                <li key="session" className="dm-line">
                  <span className="dm-line-icon" aria-hidden="true">
                    <PenLine size={16} />
                  </span>
                  <span className="dm-line-text">
                    <span className="dm-line-title">{t('centre.now.sessionOpen')}</span>
                    <span className="dm-line-meta tabular">{time.label}</span>
                  </span>
                  <Button variant="subtle" className="dm-line-action" onClick={onAddNote}>
                    {t('centre.now.addNote')}
                  </Button>
                </li>
              )
            }
            return (
              <li key="other-fight" className="dm-line">
                <span className="dm-line-icon" aria-hidden="true">
                  <Swords size={16} />
                </span>
                <span className="dm-line-text">
                  <span className="dm-line-title">
                    {t('centre.now.otherFight', { count: line.count })}
                  </span>
                </span>
                <Button
                  component={Link}
                  to={`${base}/combat`}
                  variant="subtle"
                  className="dm-line-action"
                >
                  {t('centre.now.openCombat')}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/**
 * RYT-256: a text of the DM's own on two lines, so a long one never moves what is under the card.
 * When it does not fit, pressing it opens it whole; assistive technology always reads it whole.
 */
function TwoLines({ text, label }: { text: string; label: string }) {
  const lines = useRef<HTMLSpanElement>(null)
  const [cut, setCut] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const element = lines.current
    if (!element || open) return
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1)
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(element)
    return () => resized.disconnect()
  }, [text, open])
  return (
    <span className="dm-now-lines-of" data-cut={cut || undefined} data-open={open || undefined}>
      <span ref={lines} className="dm-now-lines-text user-copy">
        {text}
      </span>
      {cut && (
        <UnstyledButton
          className="dm-now-lines-toggle"
          aria-label={label}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <ChevronDown size={18} aria-hidden="true" />
        </UnstyledButton>
      )}
    </span>
  )
}

function LiveLabel({ text, right }: { text: string; right?: ReactNode }) {
  return (
    <p className="dm-now-label">
      <span className="dm-now-dot" aria-hidden="true" />
      <span className="dm-now-label-text">{text}</span>
      {right}
    </p>
  )
}

function MainCard({
  main,
  filled,
  base,
  scene,
  party,
  elapsed,
  start,
  onAddNote,
  retry,
  first,
}: {
  main: DmNowMain
  filled: DmNowView['filled']
  base: string
  scene: string
  party: ReactNode
  elapsed: (openedAt: string) => Elapsed
  start: { run: () => void; pending: boolean; failed: boolean }
  onAddNote: () => void
  retry: { fight: () => void; session: () => void; thread: () => void }
  first: FirstSession
}) {
  const { t } = useTranslation()
  const nameId = useId()

  if (main.kind === 'loading')
    return (
      <div className="dm-now-card" data-state="loading" aria-busy="true">
        <Skeleton className="dm-now-skeleton-line" />
        <Skeleton className="dm-now-skeleton-title" />
        <Skeleton className="dm-now-skeleton-action" />
      </div>
    )

  if (main.kind === 'error')
    return (
      <div className="dm-now-card" data-state="error">
        <QueryFeedback pending={false} error retry={retry.fight} />
      </div>
    )

  if (main.kind === 'fight') {
    const turn = main.turn
    return (
      <div className="dm-now-card" data-state="fight">
        <div className="dm-now-fight">
          <div className="dm-now-text">
            <LiveLabel
              text={t('centre.now.fight')}
              right={
                <span className="dm-now-label-value tabular">
                  {main.round === null
                    ? t('centre.now.initiative')
                    : t('centre.now.round', { round: main.round })}
                </span>
              }
            />
            <p className="dm-now-name user-copy" id={nameId}>
              {main.name}
            </p>
            {main.round !== null && (
              <p className="dm-now-turn" data-pending={turn === null || undefined}>
                {turn && (
                  <>
                    <span className="dm-now-turn-now user-copy">
                      {turn.now === 'hidden'
                        ? t('centre.now.hiddenTurn')
                        : turn.now
                          ? t('centre.now.turn', { name: turn.now.name })
                          : null}
                    </span>
                    {turn.now !== null && turn.after.length > 0 && (
                      <span className="dm-now-turn-after user-copy">
                        {` · ${t('centre.now.after', { names: turn.after.join(', ') })}`}
                      </span>
                    )}
                  </>
                )}
              </p>
            )}
          </div>
          <div className="dm-now-party">{party}</div>
          <Button
            component={Link}
            to={`${base}/combat/${main.encounterId}`}
            variant={filled === 'continue' ? 'filled' : 'default'}
            aria-describedby={nameId}
            rightSection={<ChevronRight size={18} aria-hidden="true" />}
            className="dm-now-action"
            data-now-action="continue"
          >
            {t('centre.now.continue')}
          </Button>
        </div>
      </div>
    )
  }

  if (main.kind === 'session') {
    const time = elapsed(main.openedAt)
    return (
      <div className="dm-now-card" data-state="session">
        <LiveLabel
          text={t('centre.now.sessionOpen')}
          right={
            <span className="dm-now-label-value tabular">
              <span aria-hidden="true">{time.short}</span>
              <span className="visually-hidden">{time.label}</span>
            </span>
          }
        />
        {scene.trim() !== '' && (
          <p className="dm-now-scene">
            <TwoLines key={scene} text={scene} label={t('centre.now.wholeScene')} />
          </p>
        )}
        {main.lastNote && (
          <p className="dm-now-note">
            <PenLine size={14} aria-hidden="true" className="dm-now-note-icon" />
            <span className="dm-now-note-text">
              <span className="dm-now-note-label">{t('centre.now.lastNote')}</span>
              <TwoLines
                key={main.lastNote}
                text={main.lastNote}
                label={t('centre.now.wholeNote')}
              />
            </span>
          </p>
        )}
        {main.fightError && (
          <div className="dm-now-trouble">
            <QueryFeedback pending={false} error secondary retry={retry.fight} />
          </div>
        )}
        <div className="dm-now-actions">
          <Button
            variant={filled === 'add-note' ? 'filled' : 'default'}
            className="dm-now-action"
            onClick={onAddNote}
            data-now-action="add-note"
          >
            {t('centre.now.addNote')}
          </Button>
          <Button
            component={Link}
            to={`${base}/session?close=1`}
            variant="default"
            className="dm-now-action"
          >
            {t('centre.now.closeSession')}
          </Button>
        </div>
      </div>
    )
  }

  const startAction = (
    <StartAction
      start={main.start}
      filled={filled === 'start'}
      base={base}
      run={start}
      retry={retry.session}
    />
  )

  if (main.kind === 'thread')
    return (
      <div className="dm-now-card" data-state="thread">
        <LiveLabel text={t('centre.now.lastTime')} />
        {main.nextScene.trim() !== '' && (
          <p className="dm-now-scene">
            <TwoLines
              key={main.nextScene}
              text={main.nextScene}
              label={t('centre.now.wholeScene')}
            />
          </p>
        )}
        {main.pendingReward.trim() !== '' && (
          <p className="dm-now-sub">
            <TwoLines
              key={main.pendingReward}
              text={t('centre.now.pendingReward', { reward: main.pendingReward })}
              label={t('centre.now.wholeReward')}
            />
          </p>
        )}
        {main.hasRecap && (
          <Link to={`${base}/chronicles`} className="dm-now-link">
            {t('centre.now.readRecap')}
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
        )}
        {startAction}
      </div>
    )

  return (
    <div className="dm-now-card" data-state="first">
      <LiveLabel text={t('centre.now.first')} />
      {first.fact && <p className="dm-now-fact">{first.fact}</p>}
      {main.threadError && (
        <div className="dm-now-trouble">
          <QueryFeedback pending={false} error secondary retry={retry.thread} />
        </div>
      )}
      {/* The next preparation step is the page's one filled action: it sits in the strong object. */}
      {filled === 'prep' && first.prep ? (
        <div className="dm-now-actions">
          <Button
            component={Link}
            to={first.prep.href}
            variant="filled"
            className="dm-now-action"
            rightSection={<ArrowRight size={18} aria-hidden="true" />}
            data-now-action="prep"
          >
            {first.prep.label}
          </Button>
          {startAction}
        </div>
      ) : (
        startAction
      )}
    </div>
  )
}

/** "Empezar sesión", or what stands in for it when the session read failed or there is no live
 * layer (demo): the journal link. */
function StartAction({
  start,
  filled,
  base,
  run,
  retry,
}: {
  start: 'offer' | 'retry' | 'hidden'
  filled: boolean
  base: string
  run: { run: () => void; pending: boolean; failed: boolean }
  retry: () => void
}) {
  const { t } = useTranslation()
  if (start === 'hidden')
    return (
      <Button component={Link} to={`${base}/session`} variant="default" className="dm-now-action">
        {t('centre.now.journal')}
      </Button>
    )
  return (
    <>
      {start === 'retry' && (
        <p className="dm-now-error" role="alert">
          <span>{t('centre.now.sessionError')}</span>
          <Button variant="subtle" className="dm-now-retry" onClick={retry}>
            {t('common.retry')}
          </Button>
        </p>
      )}
      {run.failed && start === 'offer' && (
        <p className="dm-now-error" role="alert">
          {t('centre.now.startError')}
        </p>
      )}
      <Button
        variant={filled ? 'filled' : 'default'}
        className="dm-now-action"
        disabled={start === 'retry'}
        // Not `loading`: a disabled button drops the DM's focus on the page while it waits.
        aria-disabled={run.pending || undefined}
        rightSection={run.pending ? <Loader size={16} aria-hidden="true" /> : undefined}
        onClick={() => {
          if (!run.pending) run.run()
        }}
        data-now-action="start"
      >
        {t('centre.now.startSession')}
      </Button>
    </>
  )
}
