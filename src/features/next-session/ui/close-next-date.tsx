import { useRef, useState, type ReactNode } from 'react'
import { Button, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { CalendarCheck, CalendarDays, ChevronRight, PenLine, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { newRequestId } from '@/shared/lib/request-id'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Modal } from '@/shared/ui/overlays'
import { deviceZone, useNextSession } from '../api'
import { closeOffer } from '../domain/close-offer'
import type { CloseNext, DateDraft, NextDate, NextSession } from '../domain/next-session'
import { dayIn, dayParts, whenText } from '../domain/when'
import {
  draftOf,
  erasesAnswers,
  isStale,
  sameDraft,
  seenOf,
  standing,
  startDraft,
  type DayDraft,
  type Seen,
} from './date-draft'
import { DateForm } from './date-form'
import { When } from './when'
import './date-form.css'

/** What the DM chose, over the date that was there when they did. */
type Chosen = CloseNext & { seen: Seen }

/** RYT-263 (F7): the next date in the last step of the close. It sends nothing by itself. */
export function CloseNextDate(props: {
  value: Chosen | null
  onChange: (value: Chosen | null) => void
}): ReactNode {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const session = useNextSession(campaign.id)
  if (session.data) return <Offer {...props} state={session.data} now={session.now} />
  // Asked again by itself every half minute: what failed stays said until it is read.
  const failed = session.isError || session.errorUpdateCount > 0
  return (
    <section className="close-next" aria-label={t('next.title')} aria-busy={!failed || undefined}>
      {failed && (
        <p role="alert" className="date-form-trouble">
          <span>{t('next.error.read')}</span>
          <Button
            variant="default"
            aria-disabled={session.isFetching || undefined}
            onClick={() => {
              if (!session.isFetching)
                void session
                  .refetch()
                  .then(({ data }) => data && focusWhenReady('.close-next-actions button'))
            }}
          >
            {t('common.retry')}
          </Button>
        </p>
      )}
    </section>
  )
}

/** What the close offers, and the date there is already after tonight's. */
function offerOf(state: NextSession, now: number) {
  const date = standing(state, now)
  const zone = date?.time_zone ?? state.last?.time_zone ?? deviceZone()
  const offer = closeOffer({ ...state, next: date }, dayIn(now, zone))
  const ahead: NextDate | null = offer.kind === 'already' ? offer.date : null
  return { date, offer, ahead }
}

/** The next date beside the button that finishes the game, always in sight. Pressed, it goes to it. */
export function CloseNextLine({ value }: { value: Chosen | null }): ReactNode {
  const { t, i18n } = useTranslation()
  const campaign = useCampaign()
  const session = useNextSession(campaign.id)
  // The block says why there is no date to read.
  if (!session.data) return null
  const date = value?.draft ?? offerOf(session.data, session.now).ahead
  return (
    <UnstyledButton
      className="close-next-line"
      onClick={() => {
        const block = document.querySelector('.close-next')
        block?.scrollIntoView({ block: 'center' })
        block?.querySelector('button')?.focus({ preventScroll: true })
      }}
    >
      <CalendarDays size={18} aria-hidden="true" />
      <span>{date ? t('next.saved', { when: whenText(date, i18n) }) : t('next.noDateLine')}</span>
      <ChevronRight size={18} aria-hidden="true" />
    </UnstyledButton>
  )
}

function Offer({
  value,
  onChange,
  state,
  now,
}: {
  value: Chosen | null
  onChange: (value: Chosen | null) => void
  state: NextSession
  now: number
}) {
  const { t, i18n } = useTranslation()
  const phone = useMediaQuery('(max-width: 47.99em)', false, { getInitialValueInEffect: false })
  const change = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLButtonElement>(null)
  const [said, setSaid] = useState('')
  const { date, offer, ahead } = offerOf(state, now)
  /** The form keeps what is written in it while the step is open, closed or not. */
  const [writing, setWriting] = useState<DayDraft | null>(null)
  const [open, setOpen] = useState(false)

  const choose = (draft: DateDraft) => {
    // Back to the date there is: nothing was chosen, so nothing is sent.
    if (ahead && sameDraft(draft, draftOf(ahead))) return drop()
    onChange({ draft, requestId: newRequestId(), seen: seenOf(date) })
    setSaid(t('next.saved', { when: whenText(draft, i18n) }))
    setWriting(null)
    setOpen(false)
    focusWhenReady(() => change.current)
  }
  const drop = () => {
    onChange(null)
    setSaid(ahead ? t('next.saved', { when: whenText(ahead, i18n) }) : t('next.noDateLine'))
    setWriting(null)
    setOpen(false)
    focusWhenReady(() => first.current ?? change.current)
  }
  const base: DayDraft =
    value?.draft ??
    (offer.kind === 'week' ? { ...offer.draft, day: null } : startDraft(state, ahead, deviceZone()))
  const write = () => {
    setWriting((kept) => kept ?? base)
    setOpen(true)
  }
  const stale = value !== null && isStale(value.seen, state, now, value.draft)
  const changeButton = (
    <Button
      ref={change}
      variant="default"
      leftSection={<PenLine size={18} aria-hidden="true" />}
      onClick={write}
    >
      {t('next.change')}
    </Button>
  )
  const draft = writing ?? base
  return (
    <section className="close-next" aria-labelledby="close-next">
      <When date={value?.draft ?? ahead} headingId="close-next" />
      {value && erasesAnswers(state, ahead, value.draft.day) && (
        <p className="date-form-erases">{t('next.erases')}</p>
      )}
      {stale ? (
        <div role="alert" className="date-form-trouble">
          <span>{t('next.error.stale')}</span>
          <Button variant="default" onClick={drop}>
            {t('next.error.see')}
          </Button>
        </div>
      ) : (
        <div className="close-next-actions">
          {value ? (
            <>
              {changeButton}
              <Button
                variant="default"
                leftSection={ahead ? <Undo2 size={18} aria-hidden="true" /> : undefined}
                onClick={drop}
              >
                {t(ahead ? 'centre.waiting.undo' : 'next.leaveEmpty')}
              </Button>
            </>
          ) : ahead ? (
            changeButton
          ) : (
            <>
              {offer.kind === 'week' && (
                <Button
                  ref={first}
                  variant="default"
                  leftSection={<CalendarCheck size={18} aria-hidden="true" />}
                  onClick={() => choose(offer.draft)}
                >
                  {t('next.setDay', dayParts(offer.draft.day, i18n.language))}
                </Button>
              )}
              <Button
                ref={offer.kind === 'week' ? undefined : first}
                variant="default"
                leftSection={<CalendarDays size={18} aria-hidden="true" />}
                onClick={write}
              >
                {t(offer.kind === 'week' ? 'next.otherDay' : 'next.set')}
              </Button>
            </>
          )}
        </div>
      )}
      <VisuallyHidden role="status">{said}</VisuallyHidden>
      <Modal
        opened={open}
        onClose={() => setOpen(false)}
        title={t('next.title')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        fullScreen={phone}
        classNames={{ body: 'close-next-body' }}
      >
        <DateForm
          value={draft}
          onChange={setWriting}
          today={dayIn(now, draft.zone)}
          current={ahead}
          changed={!sameDraft(draft, base)}
          erases={erasesAnswers(state, ahead, draft.day)}
          onSubmit={choose}
        />
      </Modal>
    </section>
  )
}
