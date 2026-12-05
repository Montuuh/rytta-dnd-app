import type { GivePrefill } from '../../domain/gold'
import { GoldSheet } from './gold-sheet'

/** RYT-211 Give gold: an amount split evenly or per character, with the reason the journal keeps. */
export function GiveGoldSheet({
  campaignId,
  opened,
  prefill,
  onClose,
}: {
  campaignId: string
  opened: boolean
  prefill?: GivePrefill | null
  onClose: () => void
}) {
  return (
    <GoldSheet
      campaignId={campaignId}
      direction="give"
      opened={opened}
      prefill={prefill}
      onClose={onClose}
    />
  )
}
