import { Button } from '@mantine/core'
import { HandCoins } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { GoldMovements } from './gold-movements'
import { GoldRiver } from './gold-river'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import '@/shared/ui/rows.css'
import '../sheet.css'
import './gold.css'

/**
 * RYT-211: the gold journal as a sheet. The river says where the party's gold came from and went
 * per level; below it, every movement with its reason. Give and Charge sit at the top so a DM who
 * reads a gap can act on it.
 */
export function JournalSheet({
  campaignId,
  opened,
  onClose,
  onGive,
  onCharge,
}: {
  campaignId: string
  opened: boolean
  onClose: () => void
  onGive: () => void
  onCharge: () => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const shared = {
    opened,
    onClose,
    title: t('gold.journal.title'),
    closeButtonProps: { 'aria-label': t('common.close'), size: 44 },
  }
  const inner = (
    <div className="eco-scroll">
      <div className="gd-journal-actions">
        <Button
          variant="default"
          leftSection={<HandCoins size={18} aria-hidden="true" />}
          onClick={onGive}
        >
          {t('gold.give.title')}
        </Button>
        <Button
          variant="default"
          leftSection={<CoinsGlyph size={20} aria-hidden="true" />}
          onClick={onCharge}
        >
          {t('gold.charge.title')}
        </Button>
      </div>
      <GoldRiver campaignId={campaignId} title={t('gold.river.title')} />
      <GoldMovements campaignId={campaignId} />
    </div>
  )
  return phone ? (
    <Drawer
      {...shared}
      classNames={{ content: 'eco-drawer', body: 'eco-drawer-body' }}
      position="bottom"
      size="92%"
    >
      {inner}
    </Drawer>
  ) : (
    <Drawer
      {...shared}
      classNames={{ content: 'eco-drawer', body: 'eco-drawer-body' }}
      position="right"
      size="34rem"
    >
      {inner}
    </Drawer>
  )
}
