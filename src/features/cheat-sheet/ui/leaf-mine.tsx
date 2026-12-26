import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ownSheetQuery } from '../api'
import { paperAt, type PaperPlace } from '../data/papers'
import { Names } from './names'
import { PaperSlip } from './paper'
import { Pins } from './pins'
import { Failure } from './sheet-parts'
import './mine.css'

export type LeafMineProps = {
  userId: string | null
  /** Null where no campaign can be read: only the names are there. */
  campaignId: string | null
  /** The leaf is in sight. */
  active: boolean
}

function WithConnection() {
  const { t } = useTranslation()
  return <p className="chs-away">{t('cheat.mine.offline')}</p>
}

/** The paper and the pins of this DM in this campaign, read when the leaf is and again on coming back. */
function Own({ place, active }: { place: PaperPlace; active: boolean }) {
  const { t } = useTranslation()
  const cache = useQueryClient()
  const sheet = useQuery({ ...ownSheetQuery(place), enabled: active, staleTime: 0 })
  const paper = paperAt(place, cache)
  const { text } = useSyncExternalStore(paper.subscribe, paper.get, paper.get)
  const { data } = sheet
  useEffect(() => {
    if (data) paper.seen(data)
  }, [data, paper])
  // Somebody inside a campaign that is not theirs has nothing of their own in it.
  if (data === null) return <Names campaignId={place.campaignId} />
  return (
    <>
      <Names campaignId={place.campaignId} paper={text === null ? null : paper} />
      {data === undefined && sheet.isError ? (
        <>
          {text !== null && <PaperSlip paper={paper} />}
          <Failure
            text={t('cheat.mine.failed')}
            action={t('common.retry')}
            onAction={() => void sheet.refetch()}
          />
        </>
      ) : data === undefined && sheet.isPaused ? (
        <>
          {text !== null && <PaperSlip paper={paper} />}
          <WithConnection />
        </>
      ) : (
        <>
          <PaperSlip paper={paper} />
          <Pins place={place} pins={data?.pins} active={active} />
        </>
      )}
    </>
  )
}

/** The DM's own leaf (D8, D9): names to improvise, a paper to write on and what they have pinned. */
export function LeafMine({ userId, campaignId, active }: LeafMineProps) {
  const place = useMemo(
    () => (userId && campaignId ? { userId, campaignId } : null),
    [userId, campaignId],
  )
  if (place) return <Own key={campaignId} place={place} active={active} />
  return (
    <>
      <Names campaignId={null} />
      <WithConnection />
    </>
  )
}
