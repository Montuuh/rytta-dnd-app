import type { ReactNode } from 'react'
import { MapPin } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { NextDate } from '../domain/next-session'
import { countdown, hourText, otherClock, otherClockText } from '../domain/when'
import { DatePlate, MovedPlates } from './date-plate'
import './next-session.css'

/** A date on the server, or one the DM is still choosing (without its instant or its zone). */
export type WhenDate = Pick<NextDate, 'day' | 'time' | 'place' | 'note'> &
  Partial<Pick<NextDate, 'starts_at' | 'time_zone' | 'moved_from'>>

/**
 * RYT-263: the date plate beside the hour, the place and how long is left. Narrow, or at large
 * text, the plate goes above. It measures its own width, so its container must give it one.
 */
export function When({
  date,
  look = 'plain',
  now,
  viewerZone,
  heading: Heading = 'h2',
  headingId,
  action,
}: {
  /** Null: there is no date. */
  date: WhenDate | null
  look?: 'plain' | 'moved' | 'today'
  /** The server's moment; without it nothing is said about how long is left. */
  now?: number
  /** The reader's zone: with another clock there, their own hour is said too. */
  viewerZone?: string
  heading?: 'h2' | 'h3'
  /** Names the block that holds it. */
  headingId?: string
  /** One 44px control at the end of the row (the DM's pencil). */
  action?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const from = look === 'moved' ? date?.moved_from : null
  const left =
    date?.time_zone && now !== undefined && look === 'plain'
      ? countdown({ day: date.day, time_zone: date.time_zone }, now)
      : null
  const other =
    date?.starts_at && viewerZone
      ? otherClock({ starts_at: date.starts_at, day: date.day, time: date.time }, viewerZone)
      : null
  const [hour, half] = date ? hourText(date.time, i18n.language).split(' ') : []
  return (
    <div className="next-when" data-look={from ? 'moved' : look}>
      <div className="next-when-row">
        <div className="next-when-main">
          {date && from ? (
            <MovedPlates from={from} to={date.day} />
          ) : (
            <DatePlate day={date?.day ?? null} look={look === 'today' ? 'today' : 'plain'} />
          )}
          <div className="next-when-text">
            <Heading className="next-when-label" id={headingId}>
              {t(from ? 'next.moved' : look === 'today' ? 'next.todayAt' : 'next.title')}
            </Heading>
            {date ? (
              <time
                className="next-when-hour"
                dateTime={date.starts_at ?? `${date.day}T${date.time}`}
              >
                {hour}
                {half && <small> {half}</small>}
              </time>
            ) : (
              <span className="next-when-none">{t('next.noDate')}</span>
            )}
            {date?.place && (
              <span className="next-when-place">
                <MapPin size={17} aria-hidden="true" />
                <span className="user-copy">{date.place}</span>
              </span>
            )}
            {left && left.kind !== 'today' && (
              <span className="next-when-aside">
                {left.kind === 'days' ? t('next.days', { count: left.count }) : t('next.tomorrow')}
              </span>
            )}
            {date && other && (
              <span className="next-when-aside">
                {t('next.yourClock', { when: otherClockText(other, date.day, i18n) })}
              </span>
            )}
          </div>
        </div>
        {action}
      </div>
      {date?.note && <p className="next-when-note user-copy">{date.note}</p>}
    </div>
  )
}
