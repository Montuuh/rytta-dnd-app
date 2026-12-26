import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Item, ItemContent, ItemGroup, ItemMedia, ItemTitle } from '@/shared/ui/kit/item'
import { KitEquipmentSheet } from './kit-sheets'
import { StartingKitRows } from './starting-kit-step'
import { useGold, type KitReview } from './use-kit-review'
import type { KitStatus } from '@/features/inventory'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'
import './starting-kit.css'

/** What the full wizard's equipment step works with (RYT-247, S9). */
export type WizardKit = {
  review: KitReview
  classLabel: string
  backgroundLabel: string
  /** A finished sheet is being edited: its kit was settled when it was created. */
  settled: boolean
  /** The server's word on that kit, once read. */
  status: KitStatus | null
}

/**
 * RYT-247 (S9): the quick sheet's equipment and gold rows inside the full wizard; spells have their
 * own step. A sheet being edited shows why nothing here changes: the kit came once, at creation.
 */
export function EquipmentStep({ kit }: { kit: WizardKit }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const gold = useGold()
  const { review } = kit
  if (kit.settled)
    return (
      <ItemGroup className="kit-rows">
        <Item role="listitem" className="kit-row">
          <ItemMedia className="kit-row-icon" aria-hidden="true">
            <BackpackGlyph size={22} />
          </ItemMedia>
          <ItemContent className="kit-row-content">
            <ItemTitle className="kit-row-title">{t('creation.kit.onceTitle')}</ItemTitle>
            <p className="kit-row-value">
              {kit.status?.status === 'granted'
                ? kit.status.gold
                  ? t('creation.kit.received', { amount: gold(kit.status.gold) })
                  : t('creation.kit.receivedNoGold')
                : kit.status?.status === 'undone'
                  ? t('creation.kit.undoneByDm')
                  : t('creation.kit.once')}
            </p>
          </ItemContent>
        </Item>
      </ItemGroup>
    )
  return (
    <>
      <StartingKitRows
        review={review}
        classLabel={kit.classLabel}
        backgroundLabel={kit.backgroundLabel}
        onEquipment={() => setOpen(true)}
        onSpells={() => undefined}
      />
      {review.preview.data && review.selection && (
        <KitEquipmentSheet
          opened={open}
          onClose={() => setOpen(false)}
          preview={review.preview.data}
          selection={review.selection}
          onChange={review.setSelection}
          classLabel={kit.classLabel}
          backgroundLabel={kit.backgroundLabel}
        />
      )}
    </>
  )
}
