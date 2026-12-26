import { UnstyledButton } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { CalendarArrowDown, ChevronRight, ExternalLink, Smartphone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { ContentSheet } from '@/shared/ui/content-sheet'
import { buildIcs, googleCalendarUrl, icsFileName, type CalendarEntry } from '../domain/calendar'
import type { NextDate } from '../domain/next-session'
import { hourText } from '../domain/when'
import { DatePlate } from './date-plate'
import './player-card.css'

/** Installed from Safari. Its `download` links are said to fail there, or to leave no way back. */
const installedOnApple = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true

function download(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  // Safari opens the file after asking, so the address outlives the question.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** The file is made in the same touch: nothing is waited for before the share sheet asks. */
async function addToDevice(entry: CalendarEntry) {
  const file = new File([buildIcs(entry)], icsFileName(entry.date), { type: 'text/calendar' })
  if (!installedOnApple() || !navigator.canShare?.({ files: [file] })) return download(file)
  try {
    await navigator.share({ files: [file] })
  } catch (error) {
    // Closing the share sheet is an answer, not a failure.
    if (!(error instanceof DOMException && error.name === 'AbortError')) download(file)
  }
}

/** RYT-263 (F10): the session in the person's own calendar: this device's, or Google's. */
export function CalendarSheet({
  open,
  date,
  onClose,
  onClosed,
  finalFocus,
}: {
  open: boolean
  date: NextDate
  onClose: () => void
  onClosed: () => void
  finalFocus: () => HTMLElement | null
}) {
  const { t, i18n } = useTranslation()
  const campaign = useCampaign()
  const phone = useMediaQuery('(hover: none) and (pointer: coarse) and (max-width: 47.99em)')
  const entry = { campaign: campaign.name, date }
  const hour = hourText(date.time, i18n.language)
  return (
    <ContentSheet
      open={open}
      onClose={onClose}
      onClosed={onClosed}
      title={t('next.toCalendar')}
      finalFocus={finalFocus}
    >
      <div className="calendar-entry">
        <DatePlate day={date.day} small />
        <div>
          <b className="user-copy">{campaign.name}</b>
          <small className="user-copy">{date.place ? `${hour}, ${date.place}` : hour}</small>
        </div>
      </div>
      <UnstyledButton className="calendar-way" onClick={() => void addToDevice(entry)}>
        {phone ? (
          <Smartphone size={24} aria-hidden="true" />
        ) : (
          <CalendarArrowDown size={24} aria-hidden="true" />
        )}
        <span>
          <b>{t(phone ? 'next.phoneCalendar' : 'next.deviceCalendar')}</b>
          <small>{t('next.phoneHint')}</small>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </UnstyledButton>
      <a
        className="calendar-way"
        href={googleCalendarUrl(entry)}
        target="_blank"
        rel="noopener noreferrer"
      >
        <ExternalLink size={24} aria-hidden="true" />
        <span>
          <b>{t('next.google')}</b>
          <small>{t('next.googleHint')}</small>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </a>
    </ContentSheet>
  )
}
