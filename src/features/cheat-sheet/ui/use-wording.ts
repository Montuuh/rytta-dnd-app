import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import { writeDistances, type Both, type SheetLanguage } from '../content'
import { useSheetStore } from './store'

/** A number and its unit are read together, so they stay on one line. */
const units = /(\d) (?=(?:m|cm|km|km\/h|mph|ft|feet|pies?|casillas?|squares?|PG|HP)(?![\p{L}\d]))/gu
export const holdUnits = (text: string) => text.replace(units, '$1\u00a0')

/** The sheet's texts in the reader's language and unit, and what the campaign changed of them. */
export function useWording() {
  const { i18n } = useTranslation()
  const language: SheetLanguage = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const { format } = useDistanceFormat()
  const houseRules = useSheetStore().glossary?.value.catalog?.houseRules
  const write = useCallback(
    (text: Both) => holdUnits(writeDistances(text[language], format)),
    [language, format],
  )
  const isHouse = useCallback(
    (entry: string | null) => entry !== null && (houseRules?.get(entry)?.length ?? 0) > 0,
    [houseRules],
  )
  return useMemo(() => ({ language, write, isHouse }), [language, write, isHouse])
}
