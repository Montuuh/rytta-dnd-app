import { useLayoutEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import type { StripItem } from '../domain/words'
import { OpenCount, Stop } from './stop'

/** RYT-266 (M7): in the place of "Mostrar", while that very picture is being shown. */
export function LiveHere({ item, onStopped }: { item: StripItem; onStopped: () => void }) {
  const { t } = useTranslation()
  const { id } = useCampaign()
  // "Mostrar" comes back to where the finger is.
  useLayoutEffect(() => () => ignoreSecondTap(), [])
  return (
    <div className="show-here">
      <p>
        <em>{t('showing.showing')}</em>
        {item.tableOnly ? t('showing.onTable') : <OpenCount people={item.people} />}
      </p>
      <Stop campaignId={id} show={item.show} onStopped={onStopped} />
    </div>
  )
}
