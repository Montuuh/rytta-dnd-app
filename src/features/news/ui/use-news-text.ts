import { useTranslation } from 'react-i18next'
import type { NewsText } from '../domain/text'

/** `t` over the domain's key-and-params pairs, with the options `newsLines` needs. */
export function useNewsText() {
  const { t, i18n } = useTranslation()
  const say = (text: NewsText | null): string => {
    if (!text) return ''
    const params: Record<string, string | number> = {}
    for (const [name, value] of Object.entries(text.params))
      params[name] = typeof value === 'object' ? say(value) : value
    return t(text.key, params)
  }
  const options = { language: i18n.language, someone: t('news.someone') }
  return { say, options, language: i18n.language }
}
