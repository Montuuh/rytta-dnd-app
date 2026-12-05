import { Button } from '@mantine/core'
import { Coins } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  setRewardHint,
  useRewardTools,
  type RewardMoment,
  type RewardSource,
} from './reward-context'

/** RYT-210: the way into the reward sheet from a place that hands out rewards; nothing for a Player. */
export function RewardEntry({
  source,
  moment = null,
}: {
  source: RewardSource
  /** What the place knows of the moment (an ended fight's difficulty), if anything. */
  moment?: RewardMoment | null
}) {
  const { t } = useTranslation()
  const tools = useRewardTools()
  if (!tools) return null
  return (
    <Button
      variant="default"
      leftSection={<Coins size={18} aria-hidden="true" />}
      onClick={() => {
        setRewardHint(moment)
        tools.open(source)
      }}
    >
      {t('reward.open')}
    </Button>
  )
}
