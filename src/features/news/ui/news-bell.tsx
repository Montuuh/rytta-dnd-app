import { ActionIcon, Indicator } from '@mantine/core'
import { Bell } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useConnectionPhase } from '@/shared/lib/connection-context'
import { openerOf } from '@/shared/ui/opener'
import { useNewsSummary } from '../api'
import { bellCount, bellLabel } from '../domain/text'
import { bellUnseen } from '../domain/tray'
import { newsTray, useNewsTray } from './tray-store'
import './news.css'

/**
 * N1, N5: the bell in the header of a Player's campaign screens, with the unseen count. It shows
 * only while the campaign's news layer serves a Player (not the DM, not the Player preview, not
 * the table display). Offline it keeps the last count it read.
 */
export function NewsBell({ campaignId }: { campaignId: string | undefined }) {
  const { t } = useTranslation()
  const tray = useNewsTray()
  const phase = useConnectionPhase()
  const hosted = !!campaignId && tray.host === campaignId
  const summary = useNewsSummary(campaignId, hosted && phase !== 'offline')
  if (!hosted) return null
  // While the tray is open the bell counts the rows it shows as new; else the server's count.
  const unseen = bellUnseen(tray.view, summary.data?.unseen ?? 0)
  const label = bellLabel(unseen)
  return (
    <Indicator
      label={bellCount(unseen)}
      disabled={unseen === 0}
      size={18}
      offset={8}
      className="nw-bell-mark"
      classNames={{ indicator: 'nw-bell-count tabular' }}
      // The count is in the button's name; the badge only draws it.
      attributes={{ indicator: { 'aria-hidden': true } }}
    >
      <ActionIcon
        variant="subtle"
        size={44}
        // The header's own button look (the profile and settings triggers beside it).
        className="profile-trigger-btn nw-bell"
        data-news-bell=""
        data-count={unseen}
        aria-label={t(label.key, label.params)}
        aria-haspopup="dialog"
        aria-expanded={tray.view.open}
        onClick={() => (tray.view.open ? newsTray.close() : newsTray.open(openerOf()))}
      >
        <Bell size={22} strokeWidth={1.8} aria-hidden="true" />
      </ActionIcon>
    </Indicator>
  )
}
