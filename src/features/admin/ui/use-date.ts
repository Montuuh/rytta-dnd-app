import { useTranslation } from 'react-i18next'

export function useDate() {
  const { i18n } = useTranslation()
  return (value: string | number | null, withTime = false) =>
    value
      ? new Intl.DateTimeFormat(i18n.language, {
          dateStyle: 'medium',
          ...(withTime ? { timeStyle: 'short' } : {}),
        }).format(new Date(value))
      : '—'
}
