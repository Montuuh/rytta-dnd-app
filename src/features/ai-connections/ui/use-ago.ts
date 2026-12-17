import { useTranslation } from 'react-i18next'
import { relativeTime } from '@/shared/lib/relative-time'

/** "2 h ago" or "in 3 h" in the interface language, "just now" for the last seconds. */
export function useAgo() {
  const { t, i18n } = useTranslation()
  return (iso: string) =>
    relativeTime(new Date(iso).getTime(), Date.now(), i18n.language) ?? t('common.justNow')
}
