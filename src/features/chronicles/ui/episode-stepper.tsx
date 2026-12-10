import { ActionIcon, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useOpenEpisodes } from './episodes-context'

/** "After ep. N": the moment of the story that Cast and Threads share (RYT-214 H2). */
export function EpisodeStepper({
  episode,
  latest,
  onChange,
}: {
  episode: number
  latest: number
  onChange: (episode: number) => void
}) {
  const { t } = useTranslation()
  const openEpisodes = useOpenEpisodes()
  const value = t('chronicles.episode.after', { number: episode })
  return (
    <div className="chr-stepper" role="group" aria-label={t('chronicles.episode.label')}>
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
        <>
          <UnstyledButton
            className="chr-stepper-value chr-stepper-open"
            aria-label={t('chronicles.episodes.open', { number: episode })}
            onClick={() => openEpisodes()}
          >
            {value}
          </UnstyledButton>
          <VisuallyHidden>
            <output aria-live="polite">{value}</output>
          </VisuallyHidden>
        </>
      ) : (
        <output aria-live="polite" className="chr-stepper-value">
          {value}
        </output>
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
  )
}
