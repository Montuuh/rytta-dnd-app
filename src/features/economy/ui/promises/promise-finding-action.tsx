import { Button } from '@mantine/core'
import { HandCoins } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { usePromiseTools } from '@/shared/ui/promise-context'
import { useTreasuryAnalysis } from '../../api'
import type { Finding } from '../../domain/findings'
import { isOwed } from '../../domain/gold'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'

/**
 * RYT-211: the action of the C6 finding ("a completed quest still owes its promise"). One owed
 * promise with gold: "Pay now" opens Give gold with it filled in. Otherwise: open the first owed
 * quest, where each promise can be paid or voided. Any other finding draws nothing.
 */
export function PromiseFindingAction({
  campaignId,
  finding,
  headline,
}: {
  campaignId: string
  finding: Finding
  /** The slip's headline, so the action names its finding like the slip's other actions. */
  headline: string
}) {
  const { t } = useTranslation()
  const tools = usePromiseTools()
  const { query } = useTreasuryAnalysis(campaignId)
  if (finding.rule !== 'C6' || !tools) return null
  const owed = (query.data?.promises ?? []).filter(isOwed)
  const first = owed[0]
  if (!first) return null
  const gold = owed.filter((promise) => promise.gold !== null && promise.gold > 0)
  if (owed.length === 1 && gold.length === 1)
    return (
      <Button
        variant="light"
        leftSection={<HandCoins size={18} aria-hidden="true" />}
        aria-label={t('promises.payNowAria', { what: headline })}
        onClick={() =>
          tools.give({ amount: first.gold, promiseId: first.id, questId: first.quest_id })
        }
      >
        {t('promises.payNow')}
      </Button>
    )
  if (!first.quest_id) return null
  return (
    <Button
      variant="light"
      component={Link}
      to={`/campaign/${campaignId}/quests?quest=${first.quest_id}`}
      leftSection={<ScrollGlyph size={20} aria-hidden="true" />}
      aria-label={t('promises.openQuestAria', { what: headline })}
    >
      {t('promises.openQuest')}
    </Button>
  )
}
