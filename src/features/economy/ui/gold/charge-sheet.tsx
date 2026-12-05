import { GoldSheet } from './gold-sheet'

/** RYT-211 Charge gold: services and fines with a reason, never below an empty purse. */
export function ChargeGoldSheet({
  campaignId,
  opened,
  onClose,
}: {
  campaignId: string
  opened: boolean
  onClose: () => void
}) {
  return <GoldSheet campaignId={campaignId} direction="charge" opened={opened} onClose={onClose} />
}
