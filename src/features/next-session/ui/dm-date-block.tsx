import type { ReactNode } from 'react'
import { ActionIcon } from '@mantine/core'
import { PenLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { deviceZone } from '../api'
import type { NextSession } from '../domain/next-session'
import { dayIn } from '../domain/when'
import { When } from './when'
import { WhoComes } from './who-comes'
import './date-form.css'

/** RYT-263 (F6): the date and who comes, inside "Ahora". */
export function DmDateBlock({ state, now }: { state: NextSession; now: number }): ReactNode {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const { next, people } = state
  if (!next) return null
  return (
    <div className="next-dm">
      <When
        date={next}
        // A game that runs past midnight is not "today at 19:00" any more.
        look={dayIn(now, next.time_zone) === next.day ? 'today' : 'plain'}
        now={now}
        viewerZone={deviceZone()}
        heading="h3"
        action={
          <ActionIcon
            component={Link}
            to={`/campaign/${campaign.id}/next-session`}
            variant="subtle"
            size={44}
            className="next-dm-edit"
            aria-label={t('next.edit')}
          >
            <PenLine size={20} aria-hidden="true" />
          </ActionIcon>
        }
      />
      <WhoComes people={people} campaignId={campaign.id} />
    </div>
  )
}
