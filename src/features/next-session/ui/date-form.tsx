import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button, Textarea, TextInput } from '@mantine/core'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { deviceZone } from '../api'
import { noteMax, placeMax, type DateDraft, type NextDate } from '../domain/next-session'
import { dayParts, zoneCity } from '../domain/when'
import { furthestDay, isWhole, type DayDraft } from './date-draft'
import { MonthGrid } from './month-grid'
import './date-form.css'

/**
 * RYT-263 (F1, F2): the day, the hour, the place and a note, with the one action that says what it
 * does. The page and the close own the draft, so what is written outlives the form.
 */
export function DateForm({
  value,
  onChange,
  today,
  current,
  changed,
  erases,
  busy = false,
  outdated = false,
  trouble,
  quiet,
  onSubmit,
}: {
  value: DayDraft
  onChange: (value: DayDraft) => void
  /** The day it is where the session is played. */
  today: string
  /** The date being changed; null for a new one. */
  current: NextDate | null
  /** Whether there is something to save. */
  changed: boolean
  /** The day moves and somebody had answered. */
  erases: boolean
  busy?: boolean
  /** The date being changed is not the one there is now. */
  outdated?: boolean
  /** Why it was not saved, beside the action that saves it. */
  trouble?: ReactNode
  /** A second, quiet action. */
  quiet?: ReactNode
  onSubmit: (draft: DateDraft) => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const form = useRef<HTMLFormElement>(null)
  const noteField = useRef<HTMLTextAreaElement>(null)
  const [noting, setNoting] = useState(false)
  const [dayless, setDayless] = useState(false)
  // The hour is required: a field left empty takes back the one it had.
  const hour = useRef(value.time)
  useEffect(() => {
    if (value.time) hour.current = value.time
  }, [value.time])
  const fillHour = () => {
    if (!value.time) onChange({ ...value, time: hour.current })
  }
  useEffect(() => {
    if (noting) noteField.current?.focus()
  }, [noting])

  const moves = current !== null && value.day !== null && value.day !== current.day
  const label = busy
    ? t('next.saving')
    : moves
      ? t('next.moveTo', dayParts(value.day!, i18n.language))
      : t(current ? 'common.save' : 'next.set')
  const abroad = value.zone !== deviceZone()
  const submit = () => {
    if (busy) return
    if (!value.time) return fillHour()
    if (!isWhole(value)) {
      setDayless(true)
      form.current?.querySelector<HTMLElement>('.month-day[tabindex="0"]')?.focus()
      return
    }
    if (changed) onSubmit(value)
  }
  return (
    <div className="date-form-box">
      <form
        ref={form}
        className="date-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <MonthGrid
          day={value.day}
          was={current?.day}
          today={today}
          last={furthestDay(today)}
          describedBy={dayless ? `${id}-day` : undefined}
          onPick={(day) => {
            setDayless(false)
            onChange({ ...value, day })
          }}
        />
        <div className="date-form-fields">
          <div className="date-form-pair">
            <TextInput
              type="time"
              label={t('next.hour')}
              value={value.time}
              readOnly={busy}
              description={abroad ? t('next.zone', { city: zoneCity(value.zone) }) : undefined}
              inputWrapperOrder={['label', 'input', 'description']}
              onChange={(event) => onChange({ ...value, time: event.currentTarget.value })}
              onBlur={fillHour}
            />
            <TextInput
              label={t('next.place')}
              value={value.place}
              readOnly={busy}
              maxLength={placeMax}
              autoComplete="off"
              onChange={(event) => onChange({ ...value, place: event.currentTarget.value })}
            />
          </div>
          {noting || value.note ? (
            <Textarea
              ref={noteField}
              label={t('next.note')}
              value={value.note}
              readOnly={busy}
              maxLength={noteMax}
              autosize
              minRows={2}
              onChange={(event) => {
                // Emptied, the field stays under the hands of who is writing in it.
                setNoting(true)
                onChange({ ...value, note: event.currentTarget.value })
              }}
            />
          ) : (
            <Button
              variant="subtle"
              className="date-form-note"
              leftSection={<Plus size={18} aria-hidden="true" />}
              onClick={() => setNoting(true)}
            >
              {t('next.addNote')}
            </Button>
          )}
        </div>
        <div className="date-form-foot">
          <p role="status" className="date-form-erases">
            {erases ? t('next.erases') : null}
          </p>
          {dayless && (
            <p id={`${id}-day`} role="alert" className="date-form-trouble">
              {t('next.pickDay')}
            </p>
          )}
          {trouble}
          <div className="date-form-actions">
            <Button
              type="submit"
              className="date-form-save"
              // Another date is there: looking at it comes first.
              variant={outdated ? 'default' : 'filled'}
              aria-disabled={busy || !changed || value.day === null || undefined}
              aria-busy={busy || undefined}
            >
              {label}
            </Button>
            {quiet}
          </div>
        </div>
      </form>
    </div>
  )
}
