import { useTranslation } from 'react-i18next'
import { finalAbilities, modifier } from '../../domain/rules'
import { handOf, tarotLimits, tarotPackRef, tarotSuitOf } from '../../domain/tarot'
import type { PanelProps } from './panel-types'

/** RYT-188: the tile glance of a Tarot Master's hand, or null for any other class. */
export function useTarotGlance(props: PanelProps) {
  const { t } = useTranslation()
  if (!tarotPackRef(props.build.classKey)) return null
  const wisdom = modifier(finalAbilities(props.build).wis)
  const limits = tarotLimits(props.level, tarotSuitOf(props.build.subclassKey), wisdom)
  const count = handOf(props.vitals.tracker_uses).length
  return t('tarot.glance', { count, limit: limits.handLimit })
}
