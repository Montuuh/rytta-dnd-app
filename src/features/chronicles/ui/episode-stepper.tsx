import { ActionIcon, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { hasSelector } from '../domain/shelf'
import { useOpenEpisodes } from './episodes-context'
import { tabRow } from '@/shared/ui/tab-row'

/**
 * The moment of the story that Cast and Threads share (RYT-214 H2), from the second episode on: with
 * one there is nothing to compare (RYT-258 H8). `whole` writes the full sentence, as Reparto does;
 * Hilos keeps the short one beside the map's tools (T6). A screen reader hears the full one in both.
 */
export function EpisodeStepper({
  episode,
  latest,
  onChange,
  whole = false,
}: {
  episode: number
  latest: number
  onChange: (episode: number) => void
  whole?: boolean
}) {
  const { t } = useTranslation()
  const openEpisodes = useOpenEpisodes()
  if (!hasSelector(latest)) return null
  const sentence = t('chronicles.episode.whole', { number: episode })
  const value = whole ? sentence : t('chronicles.episode.after', { number: episode })
  return (
    <div
      className={`chr-stepper${whole ? ' is-whole' : ''}`}
      role="group"
      aria-label={t('chronicles.episode.label')}
    >
      <div ref={tabRow} className="key-strip">
        <ActionIcon
          variant="subtle"
          size={44}
          aria-label={t('chronicles.episode.previous')}
          disabled={episode <= 1}
          onClick={() => onChange(Math.max(1, episode - 1))}
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </ActionIcon>
        {openEpisodes ? (
          // E1 A: the moment of the story opens the episodes sheet.
          <UnstyledButton
            className="chr-stepper-value"
            aria-label={t('chronicles.episodes.open', { number: episode })}
            onClick={() => openEpisodes()}
          >
            {value}
          </UnstyledButton>
        ) : (
          <span className="chr-stepper-value" aria-hidden="true">
            {value}
          </span>
        )}
        <ActionIcon
          variant="subtle"
          size={44}
          aria-label={t('chronicles.episode.next')}
          disabled={episode >= latest}
          onClick={() => onChange(Math.min(latest, episode + 1))}
        >
          <ChevronRight size={20} aria-hidden="true" />
        </ActionIcon>
      </div>
      <VisuallyHidden>
        <output aria-live="polite">{sentence}</output>
      </VisuallyHidden>
    </div>
  )
}
