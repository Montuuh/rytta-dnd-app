import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import type { Book } from '../domain/book'
import type { Chronicle } from '../domain/chronicle'
import { episodeView } from '../domain/cover'
import { entryPath, writeEpisodePath } from '../domain/episode-route'
import { useOpenEpisodes } from './episodes-context'

/** The day an episode was played, in the reader's language. */
const playedDay = (date: string, language: string, dateStyle: 'medium' | 'long') =>
  new Intl.DateTimeFormat(language, { dateStyle }).format(new Date(`${date}T12:00:00`))

/**
 * E1 A: the date of an episode opens the episodes sheet, where its title and date are set. On the
 * cover it is the way there from the first episode on, before the moment selector exists (H8).
 */
export function EpisodeDay({
  number,
  chronicle,
  book,
  dateStyle = 'medium',
}: {
  number: number
  chronicle: Chronicle
  book: Book
  dateStyle?: 'medium' | 'long'
}) {
  const { t, i18n } = useTranslation()
  const campaign = useCampaign()
  const navigate = useNavigate()
  const openEpisodes = useOpenEpisodes()
  const row = chronicle.episodes.find((episode) => episode.number === number)
  if (!row || !openEpisodes) return null
  const date = row.played_on && playedDay(row.played_on, i18n.language, dateStyle)
  // Another episode picked in the sheet opens where the cover would open it.
  const pick = (episode: number) => {
    if (episode === number) return
    const chapter = book.chapters.find((c) => c.episode === episode)
    const view = chapter && episodeView(book, chronicle.episodes, chapter.id)
    void navigate(
      view?.kind === 'ready'
        ? entryPath(campaign.id, view.entry)!
        : writeEpisodePath(campaign.id, { episode }),
    )
  }
  return (
    <button
      type="button"
      className={`chr-book-date${date ? '' : ' is-empty'}`}
      aria-label={date ? t('book.date.change', { date }) : t('book.date.add', { episode: number })}
      onClick={() => openEpisodes({ episode: number, onPick: pick })}
    >
      {date ?? t('book.date.none')}
    </button>
  )
}

/** A long text folded after eight lines. It is decided from the text, so nothing moves on load. */
export function FoldedText({ text, className }: { text: string; className: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  // Eight lines of a phone hold about this much; a shorter text needs no fold.
  const long = text.length > 420 || text.split('\n').length > 8
  return (
    <>
      <p className={`${className}${long && !open ? ' is-folded' : ''}`}>{text}</p>
      {long && (
        <button
          type="button"
          className="cov-quiet quiet-word"
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
        >
          {open ? t('cover.readLess') : t('cover.readAll')}
        </button>
      )}
    </>
  )
}
