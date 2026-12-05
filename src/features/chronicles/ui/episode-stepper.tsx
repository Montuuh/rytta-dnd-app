import { ActionIcon } from '@mantine/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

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
      <output aria-live="polite" className="chr-stepper-value">
        {t('chronicles.episode.after', { number: episode })}
      </output>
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
