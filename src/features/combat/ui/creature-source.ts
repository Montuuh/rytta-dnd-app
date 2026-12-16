import type { TFunction } from 'i18next'
import { entryOrigin, type PackOrigins } from '@/shared/api/pack-origins'

/**
 * RYT-174: the stat block's source line by the creature's origin in the base pack. RYT-207: a
 * creature of another pack (`<ref>--<key>`) cites that pack and its page, never the SRD.
 * RYT-226: a pack that stores no page for the language names the pack alone.
 */
export function creatureSource(
  t: TFunction,
  creature: {
    id: string
    page: number
    pack: string | undefined
    origins: PackOrigins
    language: 'en' | 'es'
  },
) {
  const { id, page, origins, language } = creature
  if (id.includes('--')) {
    const pack = creature.pack ?? ''
    return page > 0 ? t('bestiary.packPage', { page, pack }) : pack
  }
  const origin = entryOrigin(origins, 'creature', id)
  const pack = origins.title?.[language] ?? ''
  if (origin === 'own') return pack
  return origin === 'changed'
    ? t('bestiary.srdPageChanged', { page, pack })
    : t('bestiary.srdPage', { page })
}
