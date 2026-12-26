import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import type { SearchText } from '../domain/text'

/** `t` over the domain's texts: what the campaign wrote goes as it is. */
export function useSearchText() {
  const { t } = useTranslation()
  return useCallback(
    (text: SearchText) => (typeof text === 'string' ? text : t(text.key, text.params)),
    [t],
  )
}
