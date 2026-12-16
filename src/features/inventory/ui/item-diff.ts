import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { localizedDescription, localizedName } from '@/shared/lib/translations'
import type { ItemCategory, Rarity, SlotKind } from '../domain/item'
import { useWeightFormat } from './use-weight'

export type DiffLine = {
  key: string
  label: string
  before: ReactNode
  after: ReactNode
}
type Diffable = Parameters<typeof localizedName>[0] &
  Parameters<typeof localizedDescription>[0] & {
    category: ItemCategory
    rarity: Rarity
    slot_kind: SlotKind
    weight_lb?: number | null
    properties: unknown
  }

/**
 * The fields two versions of an item differ in, field by field: name, category, rarity, slot,
 * weight, rules (as a whole) and description. `key` names the field.
 */
export function useItemDiff() {
  const { t, i18n } = useTranslation()
  const { format } = useWeightFormat()
  return (now: Diffable, next: Diffable) => {
    const lines: DiffLine[] = []
    const add = (key: string, label: string, before: ReactNode, after: ReactNode) =>
      lines.push({ key, label, before, after })
    const nameNow = localizedName(now, i18n.language)
    const nameNext = localizedName(next, i18n.language)
    if (nameNow !== nameNext) add('name', t('items.change.field.name'), nameNow, nameNext)
    if (now.category !== next.category)
      add(
        'category',
        t('inventory.forge.category'),
        t(`inventory.category.${now.category}`),
        t(`inventory.category.${next.category}`),
      )
    if (now.rarity !== next.rarity)
      add(
        'rarity',
        t('items.change.field.rarity'),
        t(`inventory.rarity.${now.rarity}`),
        t(`inventory.rarity.${next.rarity}`),
      )
    if (now.slot_kind !== next.slot_kind)
      add(
        'slot',
        t('items.change.field.slot'),
        t(`inventory.slotKind.${now.slot_kind}`),
        t(`inventory.slotKind.${next.slot_kind}`),
      )
    if (Number(now.weight_lb ?? 0) !== Number(next.weight_lb ?? 0))
      add(
        'weight',
        t('inventory.card.weight'),
        format(Number(now.weight_lb ?? 0), 3),
        format(Number(next.weight_lb ?? 0), 3),
      )
    if (JSON.stringify(now.properties) !== JSON.stringify(next.properties))
      add(
        'rules',
        t('items.change.field.rules'),
        t('items.change.rulesBefore'),
        t('items.change.rulesAfter'),
      )
    const textNow = localizedDescription(now, i18n.language)
    const textNext = localizedDescription(next, i18n.language)
    if (textNow !== textNext)
      add(
        'description',
        t('items.change.field.description'),
        textNow || t('items.change.empty'),
        textNext || t('items.change.empty'),
      )
    return lines
  }
}
