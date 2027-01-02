import {
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { Button, TextInput, UnstyledButton } from '@mantine/core'
import { CalendarPlus, Check, ChevronRight, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { lazyPart } from '@/shared/lib/failed-parts'
import { newRequestId } from '@/shared/lib/request-id'
import { focusLost } from '@/shared/ui/focus-lost'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { ReminderSlot } from '@/shared/ui/reminder-slot'
import { deviceZone, useAnswerNextSession } from '../api'
import {
  answerNoteMax,
  type Answer,
  type NextDate,
  type NextSession,
  type NextSessionReason,
} from '../domain/next-session'
import type { PlayerCardView } from '../domain/player-card'
import { rememberRoom } from './lead-room'
import { When } from './when'
import { AnswerMark, WhoComes } from './who-comes'
import './player-card.css'

const CalendarSheet = lazyPart(() =>
  import('./calendar-sheet').then((module) => ({ default: module.CalendarSheet })),
)

type DateView = Extract<PlayerCardView, { kind: 'date' }>
/** The controls of the card that take the keyboard when another one goes. */
type Spot = Answer | 'change' | 'add-note' | 'note' | 'save' | 'calendar'
type Intent = { day: string; answer: Answer; note: string; requestId: string }

const problems = {
  stale: 'next.error.dayMoved',
  closed: 'next.error.begun',
  many: 'next.error.many',
  offline: 'next.error.offline',
  date: 'next.error.answer',
  forbidden: 'next.error.answer',
  unavailable: 'next.error.answer',
} as const satisfies Record<NextSessionReason, string>

/** RYT-263 (F2, F3, F5, F10): the date, who comes and one's own answer. `playerCard` decides. */
export function PlayerCard({
  campaignId,
  state,
  next,
  day,
  view,
  now,
  preview,
  onEditing,
}: {
  campaignId: string
  state: NextSession
  next: NextDate
  /** The date and which of its days: an answer belongs to one. */
  day: string
  view: DateView
  now: number
  preview: boolean
  onEditing: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const headingId = useId()
  const { mutate } = useAnswerNextSession(campaignId)
  const card = useRef<HTMLElement>(null)
  const goTo = useRef<Spot | null>(null)
  const failed = useRef<Intent | null>(null)
  const [problem, setProblem] = useState<NextSessionReason | null>(null)
  const [said, setSaid] = useState('')
  const [draft, setDraft] = useState('')
  const [sheet, setSheet] = useState<'closed' | 'open' | 'leaving'>('closed')
  const note = state.people.find((person) => person.me)?.note ?? ''
  const { answer, controls } = view
  // Read again since the failure: what is there now may be another device's answer, so the same choice
  // is a new request. A repeat of the lost one would be taken for it, and change nothing.
  useEffect(() => {
    failed.current = null
  }, [state.now])

  const spot = (name: Spot) =>
    card.current?.querySelector<HTMLElement>(`[data-spot="${name}"]`) ?? null

  // What was pressed goes when the card opens or folds: the keyboard follows to what took its place.
  useLayoutEffect(() => {
    if (!goTo.current) return
    spot(goTo.current)?.focus()
    goTo.current = null
  })

  // Another day, or the start of the game, closed the answer that was being changed.
  const [was, setWas] = useState({ day, controls })
  if (was.day !== day || was.controls !== controls) {
    setWas({ day, controls })
    if (was.controls === 'edit') {
      if (was.day !== day) setProblem('stale')
      else if (controls === 'none' && !next.answers_open) setProblem('closed')
    }
  }
  // The day moved, or the answers closed, with the keyboard on a control that went with them. The card
  // takes it, never "Voy": one more Space must not answer. Whoever was not on the card is left alone.
  const focusInside = useRef(false)
  const before = useRef({ day, controls })
  useEffect(() => {
    const last = before.current
    before.current = { day, controls }
    const went = last.day !== day || (last.controls !== 'none' && controls === 'none')
    if (went && focusInside.current && focusLost()) card.current?.focus({ preventScroll: true })
  }, [day, controls])

  // Only the card as the next visit will find it.
  const settled = !preview && controls !== 'edit' && problem === null
  useEffect(() => {
    const drawn = card.current
    const place = drawn?.closest<HTMLElement>('.party-lead')?.parentElement
    if (!settled || !drawn || !place) return
    const watch = new ResizeObserver(() => rememberRoom(campaignId, drawn, place))
    watch.observe(drawn)
    return () => watch.disconnect()
  }, [campaignId, settled])

  const openedAt = useRef(0)
  const open = (at: Spot) => {
    openedAt.current = performance.now()
    setDraft(note)
    setProblem(null)
    goTo.current = at
    onEditing(true)
  }
  const fold = () => {
    goTo.current = 'change'
    setProblem(null)
    onEditing(false)
  }

  const send = (chosen: Answer, written: string, pressed: Spot) => {
    const last = failed.current
    // The same answer again is the same request: it may have arrived the first time.
    const intent: Intent =
      last?.day === day && last.answer === chosen && last.note === written
        ? last
        : { day, answer: chosen, note: written, requestId: newRequestId() }
    failed.current = null
    const wasEditing = controls === 'edit'
    const word = t(chosen === 'yes' ? 'next.going' : 'next.notGoing')
    setSaid(written ? `${word}. ${t('next.quoted', { note: written })}` : word)
    setProblem(null)
    onEditing(false)
    // Not once a failure has opened it again: then the keyboard goes back to what was pressed. Nor
    // while it is about to: on "Cambiar", it would look like moved by the person and stay nowhere.
    let undone = false
    focusWhenReady(() =>
      undone || card.current?.dataset.controls === 'edit' ? null : spot('change'),
    )
    mutate(
      {
        session: { id: next.id, day_revision: next.day_revision },
        answer: chosen,
        note: written,
        requestId: intent.requestId,
      },
      {
        onError: ({ reason }) => {
          undone = true
          setSaid('')
          setProblem(reason)
          const refused = reason === 'stale' || reason === 'closed'
          if (!refused) {
            failed.current = intent
            if (wasEditing) onEditing(true)
          }
          // Whoever has gone on to something else is not pulled back. WebKit never focuses a pressed
          // button: the keyboard is on the card until "Cambiar" has it.
          const at = document.activeElement
          if (focusLost() || at === card.current || at === spot('change'))
            focusWhenReady(() => (refused ? (spot('yes') ?? card.current) : spot(pressed)))
        },
      },
    )
  }

  const press = (chosen: Answer) => {
    if (controls !== 'edit') return send(chosen, '', chosen)
    const written = draft.trim()
    if (chosen === answer) return written === note ? fold() : send(chosen, written, chosen)
    // The note there was spoke of the other answer.
    send(chosen, written === note ? '' : written, chosen)
  }
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!answer) return
    const written = draft.trim()
    if (written === note) fold()
    else send(answer, written, 'save')
  }
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    fold()
  }

  const word = answer && t(answer === 'yes' ? 'next.going' : 'next.notGoing')
  const editing = controls === 'edit'
  // The line of the answer is the same while it is being changed, note included: "Cambiar" does not
  // move, so a second tap on it closes what the first opened and never lands on an answer.
  const noting = editing ? (note ? 'shown' : 'offer') : view.note
  const mine = word && (
    <div className="player-card-mine">
      <AnswerMark answer={answer} />
      <span className="player-card-said">
        <b>{word}</b>
        {noting === 'shown' && <span className="user-copy">{t('next.quoted', { note })}</span>}
      </span>
      {noting === 'offer' && (
        <UnstyledButton
          data-spot="add-note"
          className="quiet-word player-card-change is-quiet"
          onClick={() => (editing ? spot('note')?.focus() : open('note'))}
        >
          {t('next.addNote')}
        </UnstyledButton>
      )}
      {(controls === 'line' || editing) && (
        <UnstyledButton
          data-spot="change"
          className="quiet-word player-card-change"
          aria-label={t('next.changeAnswer')}
          aria-expanded={editing}
          onClick={(event) => {
            if (!editing) open(answer ?? 'yes')
            // Two quick taps leave it open.
            else if (event.timeStamp - openedAt.current > 500) fold()
          }}
        >
          {t('next.change')}
        </UnstyledButton>
      )}
    </div>
  )
  const choices = (
    <div className="player-card-choices">
      {(['yes', 'no'] as const).map((choice) => (
        <Button
          key={choice}
          data-spot={choice}
          variant={choice === 'yes' && view.fillYes ? 'filled' : 'default'}
          aria-pressed={controls === 'edit' ? choice === answer : undefined}
          leftSection={
            choice === 'yes' ? (
              <Check size={19} strokeWidth={2.6} aria-hidden="true" />
            ) : (
              <X size={19} strokeWidth={2.6} aria-hidden="true" />
            )
          }
          onClick={() => press(choice)}
        >
          {t(choice === 'yes' ? 'next.go' : 'next.notGo')}
        </Button>
      ))}
    </div>
  )
  const alert = problem && (
    <p className="player-card-alert" role="alert">
      {t(problems[problem])}
    </p>
  )

  return (
    <section
      ref={card}
      className="player-card"
      data-controls={controls}
      aria-labelledby={headingId}
      tabIndex={-1}
      onKeyDown={editing ? escape : undefined}
      onFocus={() => {
        focusInside.current = true
      }}
      onBlur={(event) => {
        // Without a place it goes to, the control may just have left with the change.
        if (event.relatedTarget)
          focusInside.current = card.current?.contains(event.relatedTarget) ?? false
      }}
    >
      <div className="player-card-top">
        <When
          date={next}
          look={view.plate}
          now={now}
          viewerZone={deviceZone()}
          headingId={headingId}
        />
        <WhoComes people={state.people} campaignId={campaignId} />
        {controls === 'ask' && (
          <div className="player-card-ask">
            {choices}
            {alert}
          </div>
        )}
      </div>

      {controls === 'edit' && (
        <form className="player-card-edit" onSubmit={save}>
          {mine}
          {choices}
          <div className="player-card-note">
            <TextInput
              data-spot="note"
              label={t('next.note')}
              placeholder={answer === 'yes' ? t('next.answerHint') : undefined}
              value={draft}
              maxLength={answerNoteMax}
              autoComplete="off"
              enterKeyHint="done"
              onChange={(event) => setDraft(event.currentTarget.value)}
            />
            <Button type="submit" variant="default" data-spot="save">
              {t('common.save')}
            </Button>
          </div>
          {alert}
        </form>
      )}

      {controls !== 'ask' && controls !== 'edit' && (word || alert) && (
        <div className="player-card-rows">
          {mine}
          {view.calendar && (
            <UnstyledButton
              data-spot="calendar"
              className="player-card-row"
              aria-haspopup="dialog"
              onClick={() => setSheet('open')}
            >
              <CalendarPlus size={20} aria-hidden="true" />
              {t('next.toCalendar')}
              <ChevronRight size={18} aria-hidden="true" />
            </UnstyledButton>
          )}
          {alert}
        </div>
      )}

      {sheet !== 'closed' && (
        <PartBoundary
          look="sheet"
          name={t('next.toCalendar')}
          onClose={() => {
            goTo.current = 'calendar'
            setSheet('closed')
          }}
        >
          <Suspense fallback={null}>
            <CalendarSheet
              // Moved, or no longer going: there is nothing to add.
              open={sheet === 'open' && view.calendar}
              date={next}
              onClose={() => setSheet('leaving')}
              onClosed={() => setSheet('closed')}
              finalFocus={() => spot('calendar') ?? spot('yes') ?? card.current}
            />
          </Suspense>
        </PartBoundary>
      )}

      <p className="visually-hidden" role="status">
        {said}
      </p>
      {!preview && (
        <div className="player-card-slot">
          <ReminderSlot
            place="next-session"
            startsAt={next.starts_at}
            timeZone={next.time_zone}
            daySetAt={next.day_set_at}
            going={answer && answer === 'yes'}
          />
        </div>
      )}
    </section>
  )
}

/** Where this device had a card and the date cannot be read. */
export function UnreadCard({ retry }: { retry: () => Promise<unknown> }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  return (
    <div className="player-card player-card-unread">
      <p role="alert">{t('next.error.read')}</p>
      <Button
        variant="default"
        aria-disabled={busy || undefined}
        onClick={() => {
          if (busy) return
          setBusy(true)
          // Read at last, the button is gone: the keyboard goes to the card that came.
          void retry().finally(() => {
            setBusy(false)
            focusWhenReady('.party-lead > section.player-card', { timeout: 500 })
          })
        }}
      >
        {t('common.retry')}
      </Button>
    </div>
  )
}
