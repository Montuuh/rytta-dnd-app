import { Button } from '@mantine/core'
import { HandCoins, Scale } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { usePromiseTools } from '@/shared/ui/promise-context'
import { useRewardTools } from '@/shared/ui/reward-context'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { OpenBookGlyph } from '@/shared/ui/glyphs/drawings/open-book'

/**
 * RYT-210/211: the Treasury's gold desk. Give and charge gold, ask how much to give, and open the
 * gold journal. The tools come from the app's hosts; without them (not the DM) nothing renders.
 */
export function TreasuryGold() {
  const { t } = useTranslation()
  const gold = usePromiseTools()
  const reward = useRewardTools()
  if (!gold) return null
  return (
    <section aria-labelledby="tr-gold-title" className="tr-group">
      <h3 id="tr-gold-title" className="eco-h">
        {t('economy.gold.title')}
      </h3>
      <div className="tr-gold-actions">
        <Button
          variant="default"
          leftSection={<HandCoins size={18} aria-hidden="true" />}
          onClick={() => gold.give()}
        >
          {t('gold.give.title')}
        </Button>
        <Button
          variant="default"
          leftSection={<CoinsGlyph size={20} aria-hidden="true" />}
          onClick={() => gold.charge()}
        >
          {t('gold.charge.title')}
        </Button>
      </div>
      <div className="tr-gold-links">
        {reward && (
          <Button
            variant="subtle"
            px={0}
            leftSection={<Scale size={18} aria-hidden="true" />}
            onClick={() => reward.open('switcher')}
          >
            {t('reward.open')}
          </Button>
        )}
        <Button
          variant="subtle"
          px={0}
          leftSection={<OpenBookGlyph size={20} aria-hidden="true" />}
          onClick={() => gold.journal()}
        >
          {t('gold.journal.title')}
        </Button>
      </div>
    </section>
  )
}
