import { useTranslation } from 'react-i18next'
import { isClassKey } from '../domain/rules'
import { resourceGlyphs } from '@/shared/ui/glyphs/resources'

export const exhaustionLevels = 6
export const ledgerFields = [
  { field: 'gold', icon: resourceGlyphs.gold, short: 'characters.gold', long: 'characters.gold' },
  {
    field: 'water_units',
    icon: resourceGlyphs.water,
    short: 'party.water',
    long: 'characters.water_units',
  },
  {
    field: 'rations',
    icon: resourceGlyphs.rations,
    short: 'party.rations',
    long: 'characters.rations',
  },
] as const
export type LedgerField = (typeof ledgerFields)[number]['field']
/** The DM's lines: water and rations first, as they are spent most. */
export const lineFields = [ledgerFields[1], ledgerFields[2], ledgerFields[0]] as const

export function useClassLevel() {
  const { t } = useTranslation()
  return (classKey: string | null, classLabel: string | null, level: number | null) =>
    level === null
      ? null
      : t('sheet.classLevel', {
          class: classKey && isClassKey(classKey) ? t(`srd.class.${classKey}`) : (classLabel ?? ''),
          level,
        })
}
