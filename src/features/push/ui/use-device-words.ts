import { useMediaQuery } from '@mantine/hooks'
import { useTranslation } from 'react-i18next'

/** "This phone" only on one; a tablet or a computer is "this device". */
export function useDeviceWords() {
  const { t } = useTranslation()
  const phone = useMediaQuery(
    '(hover: none) and (pointer: coarse) and (max-width: 47.99em)',
    false,
    { getInitialValueInEffect: false },
  )
  const which = phone ? 'phone' : 'other'
  return {
    title: t(`notices.title.${which}`),
    failed: {
      subscribe: t('notices.error'),
      save: t('notices.saveError'),
      unanswered: t(`notices.unanswered.${which}`),
    },
  }
}
