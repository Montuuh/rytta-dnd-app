import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ActionIcon } from '@mantine/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { addDays, dayText, monthWeeks } from '../domain/when'
import './date-form.css'

const monthOf = (day: string) => day.slice(0, 7)
const noon = (day: string) => new Date(`${day}T12:00:00Z`)

/** The same number in another month, or that month's last day when it is shorter. */
function inMonth(day: string, months: number) {
  const first = noon(`${monthOf(day)}-01`)
  first.setUTCMonth(first.getUTCMonth() + months + 1, 0)
  const lastDay = first.toISOString().slice(0, 10)
  const same = `${monthOf(lastDay)}-${day.slice(8)}`
  return same > lastDay ? lastDay : same
}

/** Monday to Sunday: any week with the names in the reader's language. */
const week = Array.from({ length: 7 }, (_, at) => addDays('2027-01-04', at))
const names = (language: string, weekday: 'long' | 'narrow') => {
  const format = new Intl.DateTimeFormat(language, { timeZone: 'UTC', weekday })
  return week.map((day) => format.format(noon(day)))
}

/**
 * RYT-263 (F1): one month to pick one day from. A single Tab stop: arrows by day and week, Home and
 * End within the week, Page Up and Page Down by month. Days out of reach are read, never picked.
 */
export function MonthGrid({
  day,
  was,
  today,
  last,
  describedBy,
  onPick,
}: {
  day: string | null
  /** The day it moves from, struck. */
  was?: string | null
  /** The first day that can be picked, in the session's zone, and the last one. */
  today: string
  last: string
  describedBy?: string
  onPick: (day: string) => void
}) {
  const { t, i18n } = useTranslation()
  const titleId = useId()
  const grid = useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = useState(day ?? today)
  const [shown, setShown] = useState(day)
  if (day !== shown) {
    setShown(day)
    if (day) setCursor(day)
  }
  const within = (to: string) => (to < today ? today : to > last ? last : to)
  /** The Tab stop. Its month is the one on screen, also once midnight has left it behind. */
  const at = within(cursor)
  const month = monthOf(at)
  const follow = useRef(false)
  useLayoutEffect(() => {
    if (!follow.current) return
    follow.current = false
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }, [at])
  const move = (to: string) => {
    if (to === at) return
    follow.current = true
    setCursor(to)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const monday = (noon(at).getUTCDay() + 6) % 7
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    }
    const step = steps[event.key]
    if (step !== undefined) {
      const to = addDays(at, step)
      if (to === within(to)) move(to)
    } else if (event.key === 'Home') move(within(addDays(at, -monday)))
    else if (event.key === 'End') move(within(addDays(at, 6 - monday)))
    else if (event.key === 'PageUp') move(within(inMonth(at, -1)))
    else if (event.key === 'PageDown') move(within(inMonth(at, 1)))
    else return
    event.preventDefault()
  }
  const turn = (by: 1 | -1) => {
    const off = by < 0 ? month <= monthOf(today) : month >= monthOf(last)
    const Icon = by < 0 ? ChevronLeft : ChevronRight
    return (
      <ActionIcon
        variant="subtle"
        size={44}
        // Not `disabled`: the keyboard stays on it when the limit is reached.
        aria-disabled={off || undefined}
        aria-label={t(by < 0 ? 'next.previousMonth' : 'next.nextMonth')}
        onClick={() => {
          if (!off) setCursor(within(inMonth(at, by)))
        }}
      >
        <Icon size={22} aria-hidden="true" />
      </ActionIcon>
    )
  }
  const long = names(i18n.language, 'long')
  const narrow = names(i18n.language, 'narrow')
  return (
    <div className="month">
      <div className="month-head">
        {turn(-1)}
        <h2 id={titleId} aria-live="polite">
          {new Intl.DateTimeFormat(i18n.language, {
            timeZone: 'UTC',
            month: 'long',
            year: 'numeric',
          }).format(noon(`${month}-01`))}
        </h2>
        {turn(1)}
      </div>
      <div
        ref={grid}
        role="grid"
        className="month-grid"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        onKeyDown={onKeyDown}
      >
        <div role="row" className="month-row month-names">
          {narrow.map((letter, index) => (
            <span key={long[index]} role="columnheader" aria-label={long[index]}>
              {letter}
            </span>
          ))}
        </div>
        {monthWeeks(month).map((days, index) => (
          <div key={index} role="row" className="month-row">
            {days.map((date, weekday) =>
              date ? (
                <button
                  key={date}
                  type="button"
                  role="gridcell"
                  className="month-day"
                  aria-label={dayText(date, i18n, true)}
                  aria-selected={date === day}
                  aria-current={date === today ? 'date' : undefined}
                  aria-disabled={date !== within(date) || undefined}
                  data-was={(date === was && date !== day) || undefined}
                  tabIndex={date === at ? 0 : -1}
                  onClick={() => {
                    if (date !== within(date)) return
                    setCursor(date)
                    onPick(date)
                  }}
                >
                  <span>{Number(date.slice(8))}</span>
                </button>
              ) : (
                <span key={weekday} role="gridcell" />
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
