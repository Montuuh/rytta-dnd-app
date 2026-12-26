import { useTranslation } from 'react-i18next'
import type { StepGap } from '../../domain/creation'

/** The words of a choice left open, as the wizard names it on Next and on the review. */
export function useGapText() {
  const { t } = useTranslation()
  return (gap: StepGap) => {
    switch (gap.kind) {
      case 'bonuses':
        return t('wizard.gap.bonuses')
      case 'skills':
        return t('wizard.gap.skills', { count: gap.missing })
      case 'cantrips':
        return t('wizard.gap.cantrips', { count: gap.missing })
      case 'spells':
        return t('wizard.gap.spells', { count: gap.missing })
    }
  }
}
