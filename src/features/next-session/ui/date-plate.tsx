import { ArrowRight, CalendarDays } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { dayParts, dayText } from '../domain/when'
import './next-session.css'

/**
 * RYT-263: a day as a leaf torn off a calendar. `off` is the day that no longer stands, struck;
 * `today` says so in place of the weekday; without a day it is an empty outline.
 */
export function DatePlate({
  day,
  look = 'plain',
  small = false,
}: {
  day: string | null
  look?: 'plain' | 'off' | 'today'
  small?: boolean
}) {
  const { t, i18n } = useTranslation()
  const size = small ? 'small' : undefined
  if (!day)
    return (
      <span
        className="next-plate"
        data-look="empty"
        data-size={size}
        role="img"
        aria-label={t('next.noDate')}
      >
        <CalendarDays size={small ? 24 : 32} strokeWidth={1.6} aria-hidden="true" />
      </span>
    )
  const parts = dayParts(day, i18n.language)
  return (
    <span
      className="next-plate"
      data-look={look}
      data-size={size}
      role="img"
      aria-label={dayText(day, i18n)}
    >
      <span className="next-plate-word">{look === 'today' ? t('next.today') : parts.weekday}</span>
      <span className="next-plate-day">{parts.day}</span>
      <span className="next-plate-word">{parts.month}</span>
    </span>
  )
}

/** The day there was, struck, and the one there is now. */
export function MovedPlates({ from, to }: { from: string; to: string }) {
  const { t, i18n } = useTranslation()
  return (
    <span
      className="next-moved"
      role="img"
      aria-label={t('next.movedLabel', { from: dayText(from, i18n), to: dayText(to, i18n) })}
    >
      <span aria-hidden="true">
        <DatePlate day={from} look="off" small />
        <ArrowRight size={24} />
        <DatePlate day={to} />
      </span>
    </span>
  )
}
