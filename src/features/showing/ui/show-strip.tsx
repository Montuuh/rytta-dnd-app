import { Suspense, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { CampaignScope } from '@/features/campaigns'
import { lazyPart } from '@/shared/lib/failed-parts'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { usePhone } from '@/shared/ui/use-viewport'
import { useDmShows } from '../api'
import { tableMayLook } from '../domain/shared-view'
import type { DmShows } from '../domain/shows'
import { newlyOpened, playerName, stripView } from '../domain/words'
import { useTight } from './use-tight'

const StripRow = lazyPart(() =>
  import('./strip-row').then((module) => ({ default: module.StripRow })),
)
const StripFaces = lazyPart(() =>
  import('./strip-row').then((module) => ({ default: module.StripFaces })),
)

/** Where the keyboard goes when what it was on leaves with the strip. */
const pageHeading = () => {
  const page = document.getElementById('main-content')
  const heading = page?.querySelector<HTMLElement>('h1[tabindex], [data-leave-focus]')
  return heading ?? page
}

/** RYT-266 (M7): the first row of "Mostrando", among the notices at the top. */
export function ShowStrip({ campaignId }: { campaignId: string }): ReactNode {
  const { t, i18n } = useTranslation()
  const { pathname } = useLocation()
  const { data } = useDmShows(campaignId)
  const [seen, setSeen] = useState<DmShows | undefined>(data)
  const [said, setSaid] = useState('')
  if (data && data !== seen) {
    setSeen(data)
    // What the table must not read, it must not hear either.
    const known = ({ live, ...rest }: DmShows) => ({
      ...rest,
      live: live.filter(({ for_all }) => !tableMayLook(pathname, for_all)),
    })
    const came = newlyOpened(seen ? known(seen) : null, known(data))
    if (came.length > 0) {
      const names = came.map((player) => playerName(player, t('next.player')))
      setSaid(
        t(names.length === 1 ? 'showing.hasOpened' : 'showing.haveOpened', {
          names: new Intl.ListFormat(i18n.language).format(names),
        }),
      )
    }
  }
  const view = data ? stripView(data) : null
  return (
    <>
      <p className="visually-hidden" role="status">
        {said}
      </p>
      {view && view.kind !== 'none' && (
        <PartBoundary look="line" fallback={null}>
          <Suspense fallback={null}>
            <CampaignScope campaignId={campaignId}>
              <StripRow
                campaignId={campaignId}
                view={view}
                onStopped={(last) => {
                  if (last) focusWhenReady(pageHeading, { preventScroll: true })
                }}
              />
            </CampaignScope>
          </Suspense>
        </PartBoundary>
      )}
    </>
  )
}

/** On a phone, who has opened it: right under the notices, leaving with the page. */
export function ShowStripFaces({ campaignId }: { campaignId: string }): ReactNode {
  const phone = usePhone()
  const tight = useTight()
  const { data } = useDmShows(campaignId)
  const view = data ? stripView(data) : null
  // More than these push the page away: their count is in the row that stays.
  if (!phone || tight || view?.kind !== 'one' || view.item.people.length > 4) return null
  return (
    <PartBoundary look="line" fallback={null}>
      <Suspense fallback={null}>
        <CampaignScope campaignId={campaignId}>
          <StripFaces campaignId={campaignId} item={view.item} />
        </CampaignScope>
      </Suspense>
    </PartBoundary>
  )
}
