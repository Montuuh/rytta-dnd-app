import { useTranslation } from 'react-i18next'
import type { PaperKind, ShowContent } from '../domain/shows'

export const paperKinds = ['letter', 'note', 'poster'] as const satisfies readonly PaperKind[]

/** What the small papers say, to tell one from another before writing. */
export function useSamples(): Record<PaperKind, ShowContent> {
  const { t } = useTranslation()
  return {
    letter: {
      kind: 'letter',
      greeting: t('showing.sample.greeting'),
      body: t('showing.sample.letter'),
      signature: t('showing.sample.signature'),
    },
    note: { kind: 'note', body: t('showing.sample.note') },
    poster: {
      kind: 'poster',
      title: t('showing.wanted'),
      who: t('showing.sample.who'),
      body: t('showing.sample.poster'),
      reward: t('showing.sample.reward'),
      reward_for: t('showing.sample.rewardFor'),
      signature: '',
    },
  }
}
